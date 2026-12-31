/** Kum Saati, telefon: ana ekranla aynı süreyi ve kumu gösterir. */
import { TIMER_SYNC } from '../_shared/signals.js';
import { clockText, h } from '../_shared/ui.js';
import { SandTimer, TIMER_STATE } from './sand-timer.js';

class Phone {
  #sendInput;
  #timer;
  #time = h('p', 'ks-phone__time');
  #note = h('p', 'ks-phone__note', 'Süre bekleniyor.');
  #toggle = this.#key('timer_toggle');
  #reset = this.#key('timer_reset');
  #clock;

  constructor({ container, sendInput }) {
    this.#sendInput = sendInput;
    const root = h('div', 'ks-phone');
    const layer = h('div', 'ks-phone__layer');
    this.#toggle.hidden = true;
    this.#reset.hidden = true;
    this.#reset.textContent = 'Sıfırla';
    const keys = h('div', 'ks-phone__keys');
    keys.append(this.#toggle, this.#reset);
    root.append(h('style', '', STYLE), layer, this.#time, this.#note, keys);
    container.append(root);
    this.#timer = new SandTimer({ container: layer });
    this.#clock = setInterval(() => this.#showTime(), 100);
  }

  destroy() {
    clearInterval(this.#clock);
    this.#timer.destroy();
  }

  receive(message) {
    if (message.type !== TIMER_SYNC) return;
    const { state, canControl, ready, readyCount, playerCount, sand } = message;
    this.#timer.sync(message);
    this.#timer.visible = sand;
    this.#showTime();

    const isWaiting = state === TIMER_STATE.IDLE || state === TIMER_STATE.FINISHED;
    this.#note.textContent = state === TIMER_STATE.FINISHED && !readyCount ? 'Süre doldu!'
      : state === TIMER_STATE.PAUSED ? 'Duraklatıldı'
        : isWaiting && !canControl ? `${readyCount}/${playerCount} oyuncu hazır` : '';
    this.#toggle.hidden = !canControl && !isWaiting;
    this.#toggle.textContent = !canControl ? (ready ? 'Hazır değilim' : 'Hazırım')
      : state === TIMER_STATE.RUNNING ? 'Duraklat' : state === TIMER_STATE.PAUSED ? 'Devam et' : 'Başlat';
    this.#reset.hidden = !canControl || state === TIMER_STATE.IDLE;
  }

  #showTime() {
    const text = clockText(this.#timer.timeLeft);
    if (this.#time.textContent !== text) this.#time.textContent = text;
  }

  /** Aynı değer art arda gönderilmediği için her basış true, ardından false yollar. */
  #key(control) {
    const key = h('button', 'ks-phone__key');
    key.type = 'button';
    key.addEventListener('click', () => {
      this.#sendInput(control, true);
      this.#sendInput(control, false);
    });
    return key;
  }
}

const STYLE = `
  .ks-phone { position: absolute; inset: 0; isolation: isolate; overflow: hidden; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1rem; padding: 1rem; background: var(--night); color: var(--paper); text-align: center; }
  .ks-phone__layer { position: absolute; inset: 0; z-index: -1; }
  .ks-phone__time { padding: .1em .4em .14em; border-radius: 999px; background: rgb(10 33 36 / .82); font: 700 min(20cqw, 34cqh)/1.1 var(--display); font-variant-numeric: tabular-nums; }
  .ks-phone__note { min-height: 1.5em; font-size: 1.125rem; font-weight: 600; }
  .ks-phone__note:not(:empty) { padding: .15rem 1rem; border-radius: 999px; background: rgb(10 33 36 / .82); }
  .ks-phone__keys { display: flex; flex-direction: column; gap: .75rem; }
  .ks-phone__key { min-width: min(16rem, 70cqw); min-height: 3.5rem; border: 0; border-radius: .9rem; background: var(--player); color: var(--ink); font-size: 1.125rem; font-weight: 700; }
  .ks-phone__key:active { background: var(--paper); }
  .ks-phone__key + .ks-phone__key { background: var(--paper); }
  @container (orientation: landscape) {
    .ks-phone { gap: .6rem; }
    .ks-phone__time { font-size: min(20cqw, 30cqh); }
    .ks-phone__keys { flex-direction: row; }
    .ks-phone__key { min-width: 12rem; }
  }
`;

let phone = null;

export default {
  init(api) { phone = new Phone(api); },
  onMessage(message) { phone?.receive(message); },
  destroy() {
    phone?.destroy();
    phone = null;
  },
};
