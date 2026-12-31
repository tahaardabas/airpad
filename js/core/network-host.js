/**
 * Ana ekranın ağ katmanı: odayı açar, telefonları kabul eder, kopanların yerini tutar.
 *
 * İki ayrı bağlantı türü vardır ve karıştırılmamalıdır:
 *  - PeerJS sunucusu: yalnızca ilk eşleşme için gerekir. Koparsa içerideki telefonlar etkilenmez.
 *  - Veri kanalı: telefon ile bu ekran arasındadır. Koparsa oyuncu "koptu" sayılır.
 */
import {
  MSG, REJECT_REASON, MAX_PLAYERS, PLAYER_COLORS, TIMING,
  hostPeerId, isRoomCode, parseControllerMessage, randomRoomCode,
} from './protocol.js';

export const HOST_STATUS = Object.freeze({
  CONNECTING: 'connecting',     // Oda ilk kez açılıyor
  ONLINE: 'online',             // Yeni telefon kabul edilebilir
  RECONNECTING: 'reconnecting', // PeerJS sunucusu koptu; içeridekiler oynamaya devam eder
  FAILED: 'failed',             // Kendiliğinden düzelmez
});

const ROOM_STORAGE_KEY = 'airpad.host.room';
const JOIN_DEADLINE = 10000;
const SAME_CODE_RETRIES = 4;
const RETRY_DELAYS = [1000, 2000, 4000, 8000];
const TAG = '[AirPad host]';

export class HostNetwork {
  #handlers;
  #peer = null;
  #players = new Map(); // playerId -> { id, name, color, connected, conn, lastSeen, removeTimer }
  #activeGameId = null;
  #retryTimer = null;
  #pendingRetry = null;
  #retryCount = 0;
  #heartbeat = null;
  #lastTick = 0;
  #closed = false;

  /**
   * @param {object} handlers
   * @param {(status: string, detail: { roomCode: string|null, reason?: string }) => void} handlers.onStatus
   * @param {(players: object[]) => void} handlers.onPlayersChanged
   * @param {(player: object) => void} handlers.onPlayerJoin        Yeni ya da geri dönen oyuncu
   * @param {(playerId: string) => void} handlers.onPlayerLeave     Bağlantı koptu, yeri tutuluyor
   * @param {(playerId: string) => void} handlers.onPlayerRemoved   Süre doldu, yeri boşaldı
   * @param {(playerId: string, control: string, value: any, timestamp: number|null) => void} handlers.onInput
   */
  constructor(handlers) {
    this.#handlers = handlers;
    this.roomCode = null;
  }

  get players() {
    return Array.from(this.#players.values(), toPublic);
  }

  start() {
    if (typeof window.Peer !== 'function') {
      this.#setStatus(HOST_STATUS.FAILED, 'library');
      return;
    }
    // Sayfa yenilenirse aynı odayı geri almayı dene; telefonlar kendiliğinden döner.
    const savedCode = sessionStorage.getItem(ROOM_STORAGE_KEY);
    if (isRoomCode(savedCode)) this.#openRoom(savedCode, SAME_CODE_RETRIES);
    else this.#openRoom(randomRoomCode(), 0);

    this.#lastTick = Date.now();
    this.#heartbeat = setInterval(() => this.#checkPlayers(), 1000);
    window.addEventListener('online', () => this.#retryNow());
    window.addEventListener('pagehide', () => this.close());
  }

  /** Aktif oyunu değiştirir ve lobi durumunu herkese duyurur. */
  setActiveGame(gameId) {
    this.#activeGameId = gameId;
    this.broadcastLobby();
  }

  broadcastLobby() {
    this.broadcast({ type: MSG.LOBBY_STATE, players: this.players, activeGameId: this.#activeGameId });
  }

  broadcast(message) {
    for (const player of this.#players.values()) this.send(player.id, message);
  }

  /** @returns {boolean} Mesaj kanala verildiyse true */
  send(playerId, message) {
    const player = this.#players.get(playerId);
    if (!player?.connected || !player.conn?.open) return false;
    player.conn.send(message);
    return true;
  }

  close() {
    this.#closed = true;
    clearInterval(this.#heartbeat);
    clearTimeout(this.#retryTimer);
    for (const player of this.#players.values()) clearTimeout(player.removeTimer);
    this.#peer?.destroy();
  }

  // --- Oda ve PeerJS sunucusu ---------------------------------------------

  #openRoom(code, sameCodeRetries) {
    if (this.#closed) return;
    this.#setStatus(HOST_STATUS.CONNECTING);

    const peer = new window.Peer(hostPeerId(code), { debug: 1 });
    this.#peer = peer;
    let opened = false;

    peer.on('open', () => {
      opened = true;
      this.#retryCount = 0;
      this.roomCode = code;
      sessionStorage.setItem(ROOM_STORAGE_KEY, code);
      console.info(TAG, 'oda açık:', code);
      this.#setStatus(HOST_STATUS.ONLINE);
    });

    peer.on('connection', (conn) => this.#accept(conn));

    // Oda açıldıktan sonraki sunucu kopmaları: veri kanalları yaşar, yalnızca kayıt yenilenir.
    peer.on('disconnected', () => {
      if (!opened || this.#closed || peer !== this.#peer) return;
      this.#setStatus(HOST_STATUS.RECONNECTING);
      this.#scheduleRetry(() => { if (peer.disconnected && !peer.destroyed) peer.reconnect(); });
    });

    peer.on('error', (error) => {
      if (this.#closed || peer !== this.#peer) return;
      console.warn(TAG, 'PeerJS:', error.type, error.message);
      if (opened) return; // Ardından 'disconnected' gelir ve orada ele alınır.

      peer.destroy();
      if (error.type === 'browser-incompatible') {
        this.#setStatus(HOST_STATUS.FAILED, 'browser');
      } else if (error.type === 'unavailable-id' && sameCodeRetries > 0) {
        // Yenilenen sayfanın eski kaydı sunucuda birkaç saniye asılı kalabilir.
        this.#retryTimer = setTimeout(() => this.#openRoom(code, sameCodeRetries - 1), 1500);
      } else if (error.type === 'unavailable-id') {
        this.#openRoom(randomRoomCode(), 0);
      } else {
        this.#setStatus(HOST_STATUS.CONNECTING, 'network');
        this.#scheduleRetry(() => this.#openRoom(code, sameCodeRetries));
      }
    });
  }

  #scheduleRetry(action) {
    const delay = RETRY_DELAYS[Math.min(this.#retryCount++, RETRY_DELAYS.length - 1)];
    clearTimeout(this.#retryTimer);
    this.#pendingRetry = action;
    this.#retryTimer = setTimeout(() => this.#retryNow(), delay);
  }

  #retryNow() {
    const action = this.#pendingRetry;
    if (!action || this.#closed) return;
    clearTimeout(this.#retryTimer);
    this.#pendingRetry = null;
    action();
  }

  #setStatus(status, reason) {
    this.#handlers.onStatus(status, { roomCode: this.roomCode, reason });
  }

  // --- Telefonlar -----------------------------------------------------------

  #accept(conn) {
    let playerId = null;
    const deadline = setTimeout(() => { if (!playerId) conn.close(); }, JOIN_DEADLINE);

    conn.on('data', (raw) => {
      const message = parseControllerMessage(raw);
      if (!message) {
        console.warn(TAG, 'geçersiz mesaj yok sayıldı:', raw);
        return;
      }

      if (message.type === MSG.JOIN) {
        if (playerId && playerId !== message.playerId) return;
        clearTimeout(deadline);
        if (this.#join(conn, message)) playerId = message.playerId;
        return;
      }

      const player = this.#players.get(playerId);
      if (player?.conn !== conn) return;
      player.lastSeen = Date.now();
      if (message.type === MSG.PING) conn.send({ type: MSG.PONG });
      else this.#handlers.onInput(playerId, message.control, message.value, message.timestamp);
    });

    conn.on('close', () => {
      clearTimeout(deadline);
      if (this.#players.get(playerId)?.conn === conn) this.#drop(playerId);
    });

    conn.on('error', (error) => console.warn(TAG, 'telefon bağlantısı:', error.type, error.message));
  }

  #join(conn, { playerId, name, color }) {
    let player = this.#players.get(playerId);

    if (!player && this.#players.size >= MAX_PLAYERS) {
      this.#reject(conn, REJECT_REASON.ROOM_FULL);
      return false;
    }

    if (!player) {
      player = { id: playerId, connected: false, conn: null, removeTimer: null };
      this.#players.set(playerId, player);
    } else if (player.connected && player.conn !== conn) {
      // Eski kanal henüz kapanmadan aynı oyuncu yeniden geldi (sayfa yenileme, ikinci sekme).
      const previous = player.conn;
      this.#markDisconnected(player);
      this.#reject(previous, REJECT_REASON.REPLACED);
    }

    const isNewConnection = player.conn !== conn;
    clearTimeout(player.removeTimer);
    player.name = name;
    player.color = this.#pickColor(playerId, color, player.color);
    player.conn = conn;
    player.connected = true;
    player.lastSeen = Date.now();

    console.info(TAG, 'katıldı:', name, playerId);
    this.#playersChanged();
    if (isNewConnection) this.#handlers.onPlayerJoin(toPublic(player));
    return true;
  }

  /** İstenen renk boştaysa onu, değilse oyuncunun eski rengini ya da ilk boş rengi verir. */
  #pickColor(playerId, wanted, current) {
    const taken = new Set();
    for (const other of this.#players.values()) if (other.id !== playerId) taken.add(other.color);
    if (wanted && !taken.has(wanted)) return wanted;
    return current ?? PLAYER_COLORS.find((color) => !taken.has(color.value)).value;
  }

  #reject(conn, reason) {
    if (conn.open) conn.send({ type: MSG.REJECTED, reason });
    setTimeout(() => conn.close(), 1000); // Hemen kapatılırsa mesaj yolda kaybolur.
  }

  #drop(playerId) {
    const player = this.#players.get(playerId);
    if (!player?.connected) return;
    console.info(TAG, 'koptu:', player.name);
    this.#markDisconnected(player);
    player.removeTimer = setTimeout(() => {
      this.#players.delete(playerId);
      this.#playersChanged();
      this.#handlers.onPlayerRemoved(playerId);
    }, TIMING.REJOIN_GRACE);
    this.#playersChanged();
  }

  #markDisconnected(player) {
    player.connected = false;
    player.conn = null;
    this.#handlers.onPlayerLeave(player.id);
  }

  #checkPlayers() {
    const now = Date.now();
    const slept = now - this.#lastTick > 4000;
    this.#lastTick = now;
    for (const player of this.#players.values()) {
      if (!player.connected) continue;
      // Bilgisayar uykudan döndüyse herkesi atmadan önce telefonlara ses verme süresi tanı.
      if (slept) player.lastSeen = now;
      if (now - player.lastSeen > TIMING.DEAD_AFTER) {
        const { conn } = player;
        this.#drop(player.id);
        conn.close();
      }
    }
  }

  #playersChanged() {
    this.#handlers.onPlayersChanged(this.players);
    this.broadcastLobby();
  }
}

function toPublic({ id, name, color, connected }) {
  return { id, name, color, connected };
}
