/** Choose!, ana ekran: kura alanı, ayarlar ve telefonlara bildirim. */
import { Chime } from '../_shared/chime.js';
import { haptic } from '../_shared/signals.js';
import { SETTINGS_STYLE, button, h, loadSettings, saveSettings, settingsForm } from '../_shared/ui.js';
import { DRAW_STATE } from './draw.js';
import { FingerPicker } from './finger-picker.js';
import manifest from './manifest.js';

const SETTINGS_KEY = 'airpad.parmak-secici.ayarlar';
const PICK_SOUND = [[523, 0, 0.14], [659, 0.1, 0.14], [784, 0.2, 0.14], [1047, 0.3, 0.6]];
const WIN_PATTERN = [200, 80, 200, 80, 500];
const LOSE_PATTERN = [60];

const FIELDS = [
  { key: 'winnerCount', label: 'Kaç kişi seçilsin', options: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((count) => [count, `${count} kişi`]) },
  { key: 'idleMs', label: 'Kura kaç saniyede başlasın', options: [1500, 3000, 5000, 8000].map((ms) => [ms, `${ms / 1000} saniye`.replace('.', ',')]) },
  { key: 'selectMs', label: 'Seçim ne kadar sürsün', options: [1000, 3000, 5000].map((ms) => [ms, `${ms / 1000} saniye`]) },
  { key: 'cancelOnLift', label: 'Seçilen parmak kalkarsa kura iptal olsun' },
  { key: 'sound', label: 'Seçilince ses çalsın' },
];

class PickerScreen {
  picker;
  #api;
  #settings = loadSettings(SETTINGS_KEY, manifest.settings);
  #players = new Map(); // id -> oyuncu
  #chime = new Chime();

  constructor(api) {
    this.#api = api;
    for (const player of api.players) this.#players.set(player.id, player);

    const root = h('section', 'choose');
    const stage = h('div', 'choose__stage');
    const settings = settingsForm(FIELDS, this.#settings, (key, value) => this.#change(key, value));
    settings.hidden = true;
    const toggle = button('Ayarlar', 'choose__button', () => {
      settings.hidden = !settings.hidden;
      toggle.setAttribute('aria-expanded', String(!settings.hidden));
    });
    toggle.setAttribute('aria-expanded', 'false');
    const bar = h('footer', 'choose__bar');
    bar.append(button('Yeni kura', 'choose__button', () => this.picker.clear()), toggle, settings);
    root.append(h('style', '', STYLE), stage, bar);
    api.container.append(root);

    this.#chime.enabled = this.#settings.sound;
    this.picker = new FingerPicker({ container: stage, ...this.#drawOptions });
    this.picker.onChange(() => this.#sync());
    this.picker.onPick((result) => this.#announce(result));
    root.addEventListener('pointerup', () => this.#chime.unlock());
    this.#chime.unlock(); // Lobideki "Başlat" tıklaması hâlâ geçerli bir kullanıcı etkileşimidir
    this.#sync();
  }

  destroy() {
    this.picker.destroy();
    this.#chime.close();
  }

  join(player) {
    this.#players.set(player.id, player);
    this.#sync();
  }

  leave(playerId) {
    this.#players.delete(playerId);
    this.picker.lift(playerId);
  }

  input(playerId, control, value) {
    const player = this.#players.get(playerId);
    if (!player || control !== 'pick_ready') return;
    if (value === true) this.picker.press({ id: playerId, name: player.name, color: player.color });
    else this.picker.lift(playerId);
    this.#sync();
  }

  get #drawOptions() {
    const { winnerCount, idleMs, selectMs, cancelOnLift } = this.#settings;
    return { winnerCount, allowMultipleWinners: winnerCount > 1, idleMs, selectMs, cancelOnLift };
  }

  #change(key, value) {
    this.#settings[key] = value;
    saveSettings(SETTINGS_KEY, this.#settings);
    this.#chime.enabled = this.#settings.sound;
    this.picker.configure(this.#drawOptions);
  }

  #announce(result) {
    this.#chime.play(PICK_SOUND);
    const winners = new Set(result.winners.map(({ id }) => id));
    for (const playerId of this.#players.keys()) {
      this.#api.sendToPlayer(playerId, result);
      this.#api.sendToPlayer(playerId, haptic(winners.has(playerId) ? WIN_PATTERN : LOSE_PATTERN));
    }
    if (result.mode === 'touch') navigator.vibrate?.(WIN_PATTERN); // Telefon ya da tablet masanın ortasındaysa
  }

  /** Her telefona kuranın durumunu ve kendisinin içinde olup olmadığını bildirir. */
  #sync() {
    const { state, count, needed, wasCancelled, result } = this.picker;
    for (const playerId of this.#players.keys()) {
      this.#api.sendToPlayer(playerId, {
        type: 'PICK_STATE', state, count, needed, wasCancelled,
        isIn: this.picker.includes(playerId),
        result: state === DRAW_STATE.REVEALED ? result : null, // Yeniden bağlanan telefon sonucu kaçırmasın
      });
    }
  }
}

const STYLE = `
  .choose { position: absolute; inset: 0; display: flex; flex-direction: column; background: #ff9800; }
  .choose__stage { flex: 1; min-height: 0; position: relative; }
  .choose__bar { position: relative; display: flex; flex-wrap: wrap; align-items: center; gap: .75rem; padding: .75rem clamp(1rem, 3vw, 2.5rem) 1rem; }
  .choose__bar .settings { position: absolute; bottom: 100%; left: clamp(1rem, 3vw, 2.5rem); width: min(52rem, calc(100% - 2rem)); }
  .choose__button { padding: .6rem 1.1rem; border: 0; border-radius: .6rem; background: var(--ink); color: var(--paper); font-weight: 600; cursor: pointer; }
  .choose__button:hover { background: var(--panel); }
  .choose :focus-visible { outline-color: var(--ink); }
  ${SETTINGS_STYLE}
`;

let screen = null;

export default {
  init(api) { screen = new PickerScreen(api); },
  onPlayerInput(playerId, control, value) { screen?.input(playerId, control, value); },
  onPlayerJoin(player) { screen?.join(player); },
  onPlayerLeave(playerId) { screen?.leave(playerId); },
  destroy() {
    screen?.destroy();
    screen = null;
  },

  // Açık olan ekranın sonucunu dışarıdan dinlemek için
  onPick(handler) { return screen?.picker.onPick(handler); },
};
