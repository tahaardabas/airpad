/**
 * Telefonun ağ katmanı: odaya bağlanır, koparsa aynı playerId ile geri döner,
 * tuş girdilerini yalnızca değiştiklerinde gönderir.
 *
 * Her deneme sıfırdan bir Peer kurar. Yarım kalmış bir WebRTC oturumunu onarmaya
 * çalışmaktan daha yavaş değildir ve her kopma türünde aynı şekilde çalışır.
 */
import { MSG, TIMING, hostPeerId, parseHostMessage, randomId } from './protocol.js';

export const LINK = Object.freeze({
  IDLE: 'idle',
  CONNECTING: 'connecting',     // İlk bağlanma
  CONNECTED: 'connected',
  RECONNECTING: 'reconnecting', // Koptu, kendiliğinden deniyor
  FAILED: 'failed',             // Kullanıcının bir şey yapması gerekiyor (reason alanına bakın)
});

const RETRY_DELAYS = [300, 1000, 2000, 4000, 5000];
const FIRST_CONNECT_ATTEMPTS = 3;
const TAG = '[AirPad telefon]';

export class ControllerNetwork {
  #handlers;
  #session = null; // { roomCode, playerId, name, color }
  #state = LINK.IDLE;
  #peer = null;
  #conn = null;
  #run = 0;        // Eski denemelerden geç gelen olayları ayıklar
  #attempts = 0;
  #everJoined = false;
  #lostAt = 0;
  #connectTimer = null;
  #retryTimer = null;
  #pingTimer = null;
  #lastSeen = 0;
  #lastTick = 0;
  #pingSentAt = 0;
  #inputs = new InputFilter((control, value) => this.#transmit(control, value));

  /**
   * @param {object} handlers
   * @param {(state: string, detail: { reason?: string, attempts: number }) => void} handlers.onStatus
   * @param {(message: object) => void} handlers.onMessage
   * @param {(milliseconds: number) => void} handlers.onLatency
   */
  constructor(handlers) {
    this.#handlers = handlers;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.#wake();
    });
    window.addEventListener('online', () => this.#wake());
    // Sekme kapanınca ana ekran beklemeden haberdar olsun.
    window.addEventListener('pagehide', () => this.#dropTransport());
    window.addEventListener('pageshow', (event) => { if (event.persisted) this.#wake(); });
  }

  get state() {
    return this.#state;
  }

  connect(session) {
    this.#session = session;
    this.#everJoined = false;
    this.#attempts = 0;
    if (typeof window.Peer !== 'function') {
      this.#fail('library');
      return;
    }
    this.#attempt();
  }

  /** Oyuncunun adı/rengi ana ekranda değiştiyse sonraki yeniden bağlanmalar bunu kullanır. */
  updateProfile(profile) {
    if (this.#session) Object.assign(this.#session, profile);
  }

  sendInput(control, value) {
    if (this.#state === LINK.CONNECTED) this.#inputs.push(control, value);
  }

  close() {
    this.#session = null;
    this.#dropTransport();
    this.#setState(LINK.IDLE);
  }

  // --- Bağlanma -------------------------------------------------------------

  #attempt() {
    this.#dropTransport();
    const run = this.#run;
    const isCurrent = () => run === this.#run;
    const retry = (reason) => { if (isCurrent()) this.#retry(reason); };

    this.#attempts += 1;
    this.#setState(this.#everJoined ? LINK.RECONNECTING : LINK.CONNECTING);
    this.#connectTimer = setTimeout(() => retry('timeout'), TIMING.CONNECT_TIMEOUT);

    // Kimliği burada üretmek, PeerJS'in önce sunucudan kimlik istemesini gereksiz kılar.
    const peer = new window.Peer(`airpad-c-${randomId()}`, { debug: 1 });
    this.#peer = peer;

    peer.on('open', () => {
      if (!isCurrent()) return;
      const conn = peer.connect(hostPeerId(this.#session.roomCode), { reliable: true, serialization: 'json' });
      this.#conn = conn;
      conn.on('open', () => {
        if (!isCurrent()) return;
        const { playerId, name, color } = this.#session;
        conn.send({ type: MSG.JOIN, playerId, name, color });
      });
      conn.on('data', (raw) => { if (isCurrent()) this.#receive(raw); });
      conn.on('close', () => retry('closed'));
      conn.on('error', (error) => retry(error.type));
    });

    peer.on('error', (error) => {
      // Oyuna girdikten sonra PeerJS sunucusunun kopması veri kanalını etkilemez.
      if (isCurrent() && this.#state !== LINK.CONNECTED) retry(error.type);
    });
  }

  #retry(reason) {
    console.warn(TAG, 'bağlantı kurulamadı ya da koptu:', reason);
    const wasConnected = this.#state === LINK.CONNECTED;
    this.#dropTransport();
    if (wasConnected) {
      this.#lostAt = Date.now();
      this.#attempts = 0;
    }

    if (this.#everJoined) {
      if (Date.now() - this.#lostAt > TIMING.RECONNECT_LIMIT) return this.#fail('lost');
    } else if (reason === 'peer-unavailable') {
      return this.#fail('room-not-found');
    } else if (reason === 'browser-incompatible') {
      return this.#fail('browser');
    } else if (this.#attempts >= FIRST_CONNECT_ATTEMPTS) {
      // Oda bulundu ama kanal açılmadıysa suçlu genelde ağdır (mobil veri, misafir Wi-Fi'si).
      return this.#fail(reason === 'network' || reason === 'server-error' ? 'offline' : 'blocked');
    }

    this.#setState(this.#everJoined ? LINK.RECONNECTING : LINK.CONNECTING);
    const delay = RETRY_DELAYS[Math.min(this.#attempts, RETRY_DELAYS.length - 1)];
    this.#retryTimer = setTimeout(() => this.#attempt(), delay);
  }

  #fail(reason) {
    this.#dropTransport();
    this.#setState(LINK.FAILED, reason);
  }

  #dropTransport() {
    this.#run += 1;
    clearTimeout(this.#connectTimer);
    clearTimeout(this.#retryTimer);
    clearInterval(this.#pingTimer);
    this.#retryTimer = null;
    this.#inputs.reset();
    this.#conn?.close();
    this.#peer?.destroy();
    this.#conn = null;
    this.#peer = null;
  }

  /** Ekran açıldı ya da internet geri geldi: beklemeden dene. */
  #wake() {
    if (!this.#session) return;
    if (this.#state === LINK.CONNECTED) {
      if (this.#conn?.open) this.#checkLink();
      else this.#retry('closed');
    } else if (this.#retryTimer) {
      clearTimeout(this.#retryTimer);
      this.#attempt();
    }
  }

  // --- Açık bağlantı ----------------------------------------------------------

  #receive(raw) {
    const message = parseHostMessage(raw);
    if (!message) return;
    this.#lastSeen = Date.now();

    if (message.type === MSG.PONG) {
      this.#handlers.onLatency(Math.round(performance.now() - this.#pingSentAt));
      return;
    }
    if (message.type === MSG.REJECTED) {
      this.#fail(message.reason);
      return;
    }
    // İlk LOBBY_STATE, ana ekranın JOIN'i kabul ettiğinin kanıtıdır.
    if (message.type === MSG.LOBBY_STATE && this.#state !== LINK.CONNECTED) {
      clearTimeout(this.#connectTimer);
      this.#everJoined = true;
      this.#attempts = 0;
      this.#lastTick = Date.now();
      this.#setState(LINK.CONNECTED);
      this.#ping();
      this.#pingTimer = setInterval(() => this.#checkLink(), TIMING.PING_INTERVAL);
    }
    this.#handlers.onMessage(message);
  }

  #checkLink() {
    const now = Date.now();
    // Telefon uyuduysa sayaçlar durmuştur; koptu demeden önce 3 sn yanıt bekle.
    if (now - this.#lastTick > TIMING.PING_INTERVAL * 2) {
      this.#lastSeen = Math.max(this.#lastSeen, now - TIMING.DEAD_AFTER + 3000);
    }
    this.#lastTick = now;
    if (now - this.#lastSeen > TIMING.DEAD_AFTER) this.#retry('timeout');
    else this.#ping();
  }

  #ping() {
    if (!this.#conn?.open) return;
    this.#pingSentAt = performance.now();
    this.#conn.send({ type: MSG.PING });
  }

  #transmit(control, value) {
    if (this.#conn?.open) this.#conn.send({ type: MSG.INPUT, control, value, timestamp: Date.now() });
  }

  #setState(state, reason) {
    this.#state = state;
    this.#handlers.onStatus(state, { reason, attempts: this.#attempts });
  }
}

/**
 * Gereksiz paketi önler: aynı değer iki kez gönderilmez. Tuşlar (true/false) ve metin
 * anında gider; sürekli değişen sayı/nesne değerleri seyreltilir ama son değer hiç kaybolmaz.
 */
export class InputFilter {
  #emit;
  #controls = new Map(); // control -> { sent, sentAt, pending, timer }

  constructor(emit) {
    this.#emit = emit;
  }

  push(control, value) {
    let entry = this.#controls.get(control);
    if (!entry) {
      entry = { sent: undefined, sentAt: -Infinity, pending: undefined, timer: null };
      this.#controls.set(control, entry);
    }
    const isAnalog = typeof value === 'number' || typeof value === 'object';
    const wait = entry.sentAt + TIMING.ANALOG_GAP - performance.now();
    if (isAnalog && wait > 0) {
      entry.pending = value;
      entry.timer ??= setTimeout(() => this.#flush(control, entry, entry.pending), wait);
    } else {
      this.#flush(control, entry, value);
    }
  }

  reset() {
    for (const entry of this.#controls.values()) clearTimeout(entry.timer);
    this.#controls.clear();
  }

  #flush(control, entry, value) {
    clearTimeout(entry.timer);
    entry.timer = null;
    const key = JSON.stringify(value);
    if (key === entry.sent) return;
    entry.sent = key;
    entry.sentAt = performance.now();
    this.#emit(control, value);
  }
}
