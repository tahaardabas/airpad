/** Kum Saati, ana ekran: süre, kadran, ayarlar ve telefonların eşlenmesi. */
import { Chime } from '../_shared/chime.js';
import { haptic, timerSync } from '../_shared/signals.js';
import { SETTINGS_STYLE, button, clockText, h, loadSettings, saveSettings, settingsForm } from '../_shared/ui.js';
import { DIAL_STYLE, Dial } from './dial.js';
import manifest from './manifest.js';
import { SandTimer, TIMER_STATE } from './sand-timer.js';

const SETTINGS_KEY = 'airpad.kum-saati.ayarlar';
const BELL = [[880, 0, 0.5], [1175, 0.25, 0.5], [880, 0.6, 0.5], [1175, 0.85, 0.9]];

const FIELDS = [
  { key: 'bell', label: 'Süre bitince zil çalsın' },
  { key: 'haptic', label: 'Süre bitince telefonlar titresin' },
  { key: 'phoneSand', label: 'Kum telefonlarda da aksın' },
  { key: 'phoneControl', label: 'Telefonlar süreyi başlatıp durdurabilsin' },
];

const SCALES = [30, 60, 300, 600, 1800, 3600];

class SandTimerScreen {
  timer;
  #api;
  #settings = loadSettings(SETTINGS_KEY, manifest.settings);
  #players = new Map(); // id -> { ready }
  #chime = new Chime();
  #parts;
  #dial;
  #clock;

  constructor(api) {
    this.#api = api;
    for (const { id } of api.players) this.#players.set(id, { ready: false });

    const root = h('section', 'ks');
    const layer = h('div', 'ks__layer');
    this.#dial = new Dial(this.#settings);
    const parts = {
      face: h('div', 'ks__face'),
      time: button('', 'ks__time', () => this.#openDial()),
      note: h('p', 'ks__note'),
      toggle: button('Başlat', 'button', () => this.toggle()),
      reset: button('Sıfırla', 'ks__button', () => this.reset()),
      editor: h('div', 'ks__editor'),
      scales: h('div', 'ks__scales'),
      settings: settingsForm(FIELDS, this.#settings, (key, value) => this.#change(key, value)),
      options: button('Ayarlar', 'ks__button', () => {
        parts.settings.hidden = !parts.settings.hidden;
        parts.options.setAttribute('aria-expanded', String(!parts.settings.hidden));
      }),
    };
    this.#parts = parts;
    parts.time.setAttribute('aria-label', 'Süreyi değiştir');
    parts.settings.hidden = true;
    parts.options.setAttribute('aria-expanded', 'false');
    parts.editor.hidden = true;

    const controls = h('div', 'ks__row');
    controls.append(parts.toggle, parts.reset, parts.options);
    parts.face.append(parts.time, parts.note, controls, parts.settings);

    parts.scales.setAttribute('role', 'group');
    parts.scales.setAttribute('aria-label', 'Kadranın tam turu');
    parts.scales.append(...SCALES.map((seconds) => {
      const scale = button(seconds < 60 ? `${seconds} sn` : `${seconds / 60} dk`, 'ks__scale', () => this.#setScale(seconds));
      scale.dataset.seconds = seconds;
      return scale;
    }));
    const choices = h('div', 'ks__row');
    choices.append(button('Bu süreyi kullan', 'button', () => this.#saveDial()), button('Vazgeç', 'ks__button', () => this.#closeDial()));
    parts.editor.append(this.#dial.element, h('p', 'ks__note', 'Kadranın tam turu'), parts.scales, choices);

    root.append(h('style', '', STYLE), layer, parts.face, parts.editor);
    api.container.append(root);

    this.timer = new SandTimer({ container: layer, totalTime: this.#settings.seconds });
    this.timer.onChange(() => this.#refresh());
    this.timer.onFinish(() => this.#ring());
    root.addEventListener('pointerup', () => this.#chime.unlock());
    this.#chime.unlock(); // Lobideki "Başlat" tıklaması hâlâ geçerli bir kullanıcı etkileşimidir
    this.#clock = setInterval(() => this.#showTime(), 100);
    this.#refresh();
  }

  destroy() {
    clearInterval(this.#clock);
    this.timer.destroy();
    this.#chime.close();
  }

  toggle() {
    if (this.timer.state === TIMER_STATE.RUNNING) this.timer.pause();
    else if (this.timer.state === TIMER_STATE.PAUSED) this.timer.resume();
    else this.start();
  }

  start(seconds) {
    this.#clearReady();
    this.timer.start(seconds);
  }

  reset() {
    this.#clearReady();
    this.timer.reset();
  }

  // --- Oyuncular --------------------------------------------------------------------------

  join({ id }) {
    this.#players.set(id, { ready: false });
    this.#refresh();
  }

  leave(playerId) {
    this.#players.delete(playerId);
    this.#startWhenReady();
    this.#refresh();
  }

  input(playerId, control, value) {
    const player = this.#players.get(playerId);
    if (!player || value !== true) return;
    if (this.#settings.phoneControl) {
      if (control === 'timer_toggle') this.toggle();
      else if (control === 'timer_reset') this.reset();
    } else if (control === 'timer_toggle' && this.#isWaiting) {
      // Yetkisi olmayan telefonda aynı düğme "Hazırım" anlamına gelir.
      player.ready = !player.ready;
      this.#startWhenReady();
      this.#refresh();
    }
  }

  get #isWaiting() {
    return this.timer.state === TIMER_STATE.IDLE || this.timer.state === TIMER_STATE.FINISHED;
  }

  get #readyCount() {
    return [...this.#players.values()].filter((player) => player.ready).length;
  }

  #clearReady() {
    for (const player of this.#players.values()) player.ready = false;
  }

  #startWhenReady() {
    const editing = !this.#parts.editor.hidden;
    if (!editing && this.#isWaiting && this.#players.size && this.#readyCount === this.#players.size) this.start();
  }

  #ring() {
    if (this.#settings.bell) this.#chime.play(BELL);
    if (this.#settings.haptic) this.#api.broadcast(haptic([400, 150, 400, 150, 600]));
  }

  // --- Kadran -------------------------------------------------------------------------------

  #openDial() {
    this.timer.pause();
    this.#dial.maxSeconds = this.#settings.maxSeconds;
    this.#dial.seconds = this.timer.totalTime;
    this.#setScale(this.#settings.maxSeconds);
    this.#showDial(true);
    this.#dial.element.focus({ preventScroll: true });
  }

  #setScale(seconds) {
    this.#dial.maxSeconds = seconds;
    for (const scale of this.#parts.scales.children) {
      scale.setAttribute('aria-pressed', String(Number(scale.dataset.seconds) === seconds));
    }
  }

  #saveDial() {
    this.#settings.seconds = this.#dial.seconds;
    this.#settings.maxSeconds = this.#dial.maxSeconds;
    saveSettings(SETTINGS_KEY, this.#settings);
    this.#showDial(false);
    this.#clearReady();
    this.timer.reset(this.#dial.seconds);
  }

  #closeDial() {
    this.#showDial(false);
  }

  #showDial(open) {
    this.#parts.editor.hidden = !open;
    this.#parts.face.hidden = open;
    this.timer.visible = !open;
  }

  #change(key, value) {
    this.#settings[key] = value;
    saveSettings(SETTINGS_KEY, this.#settings);
    if (key === 'phoneControl') this.#clearReady();
    this.#refresh();
  }

  // --- Görünüm --------------------------------------------------------------------------------

  #refresh() {
    const { state } = this.timer;
    const { toggle, reset, note } = this.#parts;
    toggle.textContent = state === TIMER_STATE.RUNNING ? 'Duraklat' : state === TIMER_STATE.PAUSED ? 'Devam et' : 'Başlat';
    reset.disabled = state === TIMER_STATE.IDLE;
    note.textContent = this.#noteFor(state);
    this.#showTime();

    for (const [playerId, { ready }] of this.#players) {
      this.#api.sendToPlayer(playerId, timerSync(this.timer, {
        ready,
        readyCount: this.#readyCount,
        playerCount: this.#players.size,
        canControl: this.#settings.phoneControl,
        sand: this.#settings.phoneSand,
      }));
    }
  }

  #noteFor(state) {
    if (state === TIMER_STATE.FINISHED) return 'Süre doldu.';
    if (state === TIMER_STATE.PAUSED) return 'Duraklatıldı.';
    if (state === TIMER_STATE.RUNNING) return '';
    if (this.#readyCount) return `${this.#readyCount}/${this.#players.size} oyuncu hazır. Herkes hazır olunca süre başlar.`;
    return 'Süreyi değiştirmek için saate dokun.';
  }

  #showTime() {
    const text = clockText(this.timer.timeLeft);
    if (this.#parts.time.textContent !== text) this.#parts.time.textContent = text;
  }
}

const STYLE = `
  .ks { position: relative; isolation: isolate; min-height: 100%; display: grid; place-items: center; padding: 1.5rem clamp(1rem, 3vw, 2.5rem); overflow: hidden; background: var(--night); }
  .ks__layer { position: absolute; inset: 0; z-index: -1; }
  .ks__face, .ks__editor { display: grid; justify-items: center; gap: 1.25rem; max-width: 100%; }
  .ks__time { padding: .1em .45em .14em; border: 0; border-radius: 999px; background: rgb(10 33 36 / .82); color: var(--paper); font: 700 clamp(3.5rem, min(26vh, 17vw), 15rem)/1.1 var(--display); font-variant-numeric: tabular-nums; cursor: pointer; }
  .ks__time:hover { background: var(--well); }
  .ks__note { min-height: 1.5em; font-size: 1.25rem; font-weight: 600; text-align: center; text-wrap: balance; }
  .ks__face .ks__note:not(:empty) { padding: .2rem 1rem; border-radius: 999px; background: rgb(10 33 36 / .82); }
  .ks__row { display: flex; flex-wrap: wrap; justify-content: center; gap: .75rem; }
  .ks__button, .ks__scale { padding: .6rem 1.1rem; border: 1px solid var(--line); border-radius: .6rem; background: var(--well); color: var(--paper); font-weight: 600; cursor: pointer; }
  .ks__button:hover, .ks__scale:hover { background: var(--panel); }
  .ks__button:disabled { opacity: .5; cursor: not-allowed; }
  .ks__scales { display: flex; flex-wrap: wrap; justify-content: center; gap: .5rem; }
  .ks__scale[aria-pressed='true'] { border-color: var(--paper); background: var(--paper); color: var(--ink); }
  .ks__editor .dial { width: min(24rem, 80vw, 48vh); }
  ${DIAL_STYLE}
  ${SETTINGS_STYLE}
`;

let screen = null;

export default {
  init(api) { screen = new SandTimerScreen(api); },
  onPlayerInput(playerId, control, value) { screen?.input(playerId, control, value); },
  onPlayerJoin(player) { screen?.join(player); },
  onPlayerLeave(playerId) { screen?.leave(playerId); },
  destroy() {
    screen?.destroy();
    screen = null;
  },

  // Açık olan Kum Saati ekranını dışarıdan yönetmek için
  start(seconds) { screen?.start(seconds); },
  pause() { screen?.timer.pause(); },
  resume() { screen?.timer.resume(); },
  reset() { screen?.reset(); },
  onFinish(handler) { return screen?.timer.onFinish(handler); },
};
