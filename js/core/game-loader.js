/**
 * Oyun yükleyici: registry.js'teki klasörleri okur, seçilen oyunu başlatır ve
 * ağ olaylarını oyunun yaşam döngüsüne bağlar. Oyundaki bir hata platformu düşürmez.
 */
import { GAMES } from '../games/registry.js';
import { LAYOUT, normalizeLayout } from './controller-ui.js';
import { MAX_PLAYERS, MSG } from './protocol.js';

const HOST_HOOKS = ['init', 'onPlayerInput', 'onPlayerJoin', 'onPlayerLeave', 'destroy'];

/** Oyunların kendisinin göndermemesi gereken, platforma ait mesajlar. */
const RESERVED = new Set([MSG.LOBBY_STATE, MSG.GAME_END, MSG.PONG, MSG.REJECTED]);

function importGameFile(gameId, file) {
  if (!GAMES.includes(gameId)) throw new Error(`"${gameId}" registry.js içinde kayıtlı değil.`);
  return import(new URL(`../games/${gameId}/${file}`, import.meta.url).href);
}

function validateManifest(gameId, manifest) {
  if (!manifest) throw new Error('manifest.js "export default" ile bir nesne vermeli.');
  if (manifest.id !== gameId) throw new Error(`manifest.id "${manifest.id}", klasör adı "${gameId}" ile aynı olmalı.`);
  for (const field of ['name', 'description']) {
    if (typeof manifest[field] !== 'string' || !manifest[field]) throw new Error(`manifest.${field} eksik.`);
  }
  const { minPlayers, maxPlayers } = manifest;
  if (!Number.isInteger(minPlayers) || !Number.isInteger(maxPlayers) || minPlayers < 0 || maxPlayers < minPlayers) {
    throw new Error('minPlayers ve maxPlayers tam sayı olmalı ve 0 <= min <= max sağlanmalı.');
  }
  return {
    ...manifest,
    maxPlayers: Math.min(maxPlayers, MAX_PLAYERS),
    defaultLayout: normalizeLayout(manifest.defaultLayout),
  };
}

/** @returns {Promise<Array<{ id: string, manifest?: object, error?: Error }>>} Hatalı oyunlar da listelenir. */
export function loadCatalog() {
  return Promise.all(GAMES.map(async (id) => {
    try {
      const { default: manifest } = await importGameFile(id, 'manifest.js');
      return { id, manifest: validateManifest(id, manifest) };
    } catch (error) {
      console.error(`[AirPad] "${id}" yüklenemedi:`, error);
      return { id, error };
    }
  }));
}

/** Telefonda, "custom" düzen istendiğinde oyunun kendi kumandasını getirir. */
export async function loadControllerModule(gameId) {
  const { default: module } = await importGameFile(gameId, 'controller.js');
  if (typeof module?.init !== 'function') throw new Error(`${gameId}/controller.js bir init işlevi vermeli.`);
  return module;
}

export class GameSession {
  #manifest;
  #network;
  #onEnd;
  #stage;
  #module = null;
  #participants = new Map(); // playerId -> { layout, held: Set<control> }
  #ready = false;
  #ended = false;
  #queue = []; // init sürerken gelen katılma/ayrılmalar

  /**
   * @param {object} options
   * @param {object} options.manifest
   * @param {HTMLElement} options.container
   * @param {import('./network-host.js').HostNetwork} options.network
   * @param {() => void} options.onEnd  Oyun endGame() çağırınca
   */
  constructor({ manifest, container, network, onEnd }) {
    this.#manifest = manifest;
    this.#network = network;
    this.#onEnd = onEnd;
    // Oyun her seferinde yeni bir kutu alır; geç kalan bir çizim lobiye sızamaz.
    this.#stage = document.createElement('div');
    this.#stage.className = 'stage__game';
    container.replaceChildren(this.#stage);
  }

  async start() {
    const { default: module } = await importGameFile(this.#manifest.id, 'host.js');
    const missing = HOST_HOOKS.filter((hook) => typeof module?.[hook] !== 'function');
    if (missing.length) throw new Error(`${this.#manifest.id}/host.js içinde eksik: ${missing.join(', ')}`);
    if (this.#ended) return;

    const players = [];
    for (const player of this.#network.players) {
      if (player.connected && this.#admit(player)) players.push(player);
    }
    this.#module = module;
    await module.init({
      container: this.#stage,
      players,
      sendToPlayer: (playerId, message) => this.#sendFromGame(playerId, message),
      broadcast: (message) => {
        for (const playerId of this.#participants.keys()) this.#sendFromGame(playerId, message);
      },
      // Bir sonraki turda kapatılır: oyun endGame() çağırdıktan sonraki satırları güvenle bitirsin.
      endGame: () => setTimeout(() => { if (!this.#ended) this.#onEnd(); }),
    });
    if (this.#ended) return;
    this.#ready = true;
    for (const [hook, args] of this.#queue.splice(0)) this.#call(hook, ...args);
  }

  stop() {
    if (this.#ended) return;
    this.#ended = true;
    if (this.#module) this.#call('destroy');
    this.#stage.remove();
    this.#network.broadcast({ type: MSG.GAME_END });
  }

  handleInput(playerId, control, value) {
    const participant = this.#participants.get(playerId);
    if (!participant || !this.#ready || this.#ended) return;
    if (value === true) participant.held.add(control);
    else participant.held.delete(control);
    this.#call('onPlayerInput', playerId, control, value);
  }

  handleJoin(player) {
    // Oyun dosyası henüz yükleniyorsa start() bağlı herkesi zaten alacak.
    if (this.#ended || !this.#module) return;
    if (this.#admit(player)) this.#notify('onPlayerJoin', player);
  }

  handleLeave(playerId) {
    const participant = this.#participants.get(playerId);
    if (!participant || this.#ended) return;
    // Tuşa basılıyken kopan telefon "bıraktım" diyemez; oyun takılı kalmasın.
    for (const control of [...participant.held]) this.handleInput(playerId, control, false);
    this.#notify('onPlayerLeave', playerId);
  }

  /** Kopan oyuncunun süresi doldu: yeri varsa bekleyen bir izleyiciye geçer. */
  handleRemoved(playerId) {
    if (this.#ended || !this.#participants.delete(playerId)) return;
    const spectator = this.#network.players.find((player) => player.connected && !this.#participants.has(player.id));
    if (spectator) this.handleJoin(spectator);
  }

  /** Yer varsa oyuna alır ve kumandasını gönderir; yoksa telefonu izleyici ekranında tutar. */
  #admit(player) {
    let participant = this.#participants.get(player.id);
    if (!participant && this.#participants.size >= this.#manifest.maxPlayers) {
      this.#sendLayout(player.id, { type: LAYOUT.WAITING, message: 'Oyun dolu. Yer açılınca oyuna gireceksin.' });
      return false;
    }
    if (!participant) {
      participant = { layout: this.#manifest.defaultLayout, held: new Set() };
      this.#participants.set(player.id, participant);
    }
    this.#sendLayout(player.id, participant.layout);
    return true;
  }

  #sendLayout(playerId, layoutConfig) {
    this.#network.send(playerId, { type: MSG.GAME_START, gameId: this.#manifest.id, layoutConfig });
  }

  #sendFromGame(playerId, message) {
    const participant = this.#participants.get(playerId);
    if (!participant || this.#ended) return;
    if (typeof message?.type !== 'string' || RESERVED.has(message.type)) {
      console.warn(`[AirPad] "${this.#manifest.id}" bu mesajı gönderemez:`, message);
      return;
    }
    if (message.type === MSG.GAME_START) {
      // Oyun sürerken düzen değişikliği. Saklanır ki yeniden bağlanan telefon aynı düzeni alsın.
      participant.layout = normalizeLayout(message.layoutConfig);
      this.#sendLayout(playerId, participant.layout);
      return;
    }
    this.#network.send(playerId, message);
  }

  #notify(hook, argument) {
    if (this.#ready) this.#call(hook, argument);
    else this.#queue.push([hook, [argument]]);
  }

  #call(hook, ...args) {
    try {
      this.#module[hook](...args);
    } catch (error) {
      console.error(`[AirPad] "${this.#manifest.id}" ${hook} hatası:`, error);
    }
  }
}
