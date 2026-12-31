/** Kaos Açık Artırma, telefon: gizli teklif sürgüsü ve eşitlikte basılı tutulan kura ekranı. */
import { h } from '../_shared/ui.js';
import { createPad, pressable } from '../shared/party-pad.js';

/** Ana ekran -> telefon ekranları ve gönderdikleri girdiler */
export const BID_STATE = 'BID_STATE';
export const HOLD_STATE = 'HOLD_STATE';
export const BID_CONTROL = 'bid';
export const HOLD_CONTROL = 'hold';

/** Başkaları teklif verdikçe yeni durum gelir; sürgü bu yüzden baştan kurulmaz, yalnızca yazılar tazelenir. */
class BidView {
  node = h('div', 'bid');
  #head;
  #parts;
  #range = { min: 0, max: 0 };
  #sent = null;

  constructor({ send, head }) {
    this.#head = head;
    const slider = h('input', 'bid__slider');
    slider.type = 'range';
    slider.setAttribute('aria-label', 'Teklifin');
    slider.addEventListener('input', () => this.#draw());
    const steps = [-10, -1, 1, 10].map((step) => pressable(step > 0 ? `+${step}` : `−${-step}`, 'bid__step', () => {
      slider.value = Number(slider.value) + step; // Sınırı tarayıcı uygular
      this.#draw();
    }));
    this.#parts = {
      worth: h('p', 'pp__text'),
      note: h('p', 'pp__note'),
      amount: h('p', 'bid__amount'),
      slider,
      steps,
      submit: pressable('', 'pp__ready', () => send(BID_CONTROL, slider.value)),
      count: h('p', 'pp__text'),
    };
  }

  update({ question, worth, note, min, max, amount, doneCount, bidderCount }) {
    const parts = this.#parts;
    if (!this.node.firstChild) {
      const steps = h('div', 'bid__steps');
      steps.append(...parts.steps);
      this.node.append(this.#head(question), parts.worth, parts.note, parts.amount, parts.slider, steps, parts.submit, parts.count);
      Object.assign(parts.slider, { min, max, value: amount ?? min });
    }
    this.#range = { min, max };
    this.#sent = amount;
    parts.worth.textContent = min > 0 ? `${worth}. En az ${min} vermelisin.` : worth;
    parts.note.textContent = note ?? '';
    parts.count.textContent = `${doneCount}/${bidderCount} oyuncu teklif verdi`;
    this.#draw();
  }

  #draw() {
    const { slider, amount, submit, steps } = this.#parts;
    const { min, max } = this.#range;
    const value = Number(slider.value);
    amount.replaceChildren(h('b', '', String(value)), ` / ${max}`);
    slider.disabled = min === max;
    steps.forEach((step, index) => { step.disabled = index < 2 ? value <= min : value >= max; });
    submit.disabled = value === this.#sent;
    submit.textContent = this.#sent === null ? 'Teklifi gönder' : value === this.#sent ? 'Teklifin gönderildi' : 'Teklifi değiştir';
  }
}

class HoldView {
  node = h('div', 'hold');
  #title = h('b', 'pp__title');
  #text = h('span', 'pp__text');
  #send;
  #pointer = null;
  #release = () => this.#letGo();

  constructor({ send }) {
    this.#send = send;
    this.node.setAttribute('role', 'button');
    this.node.append(this.#title, this.#text);
    this.node.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      if (this.#pointer !== null) return;
      this.#pointer = event.pointerId;
      try { this.node.setPointerCapture(event.pointerId); } catch { /* parmak çoktan kalkmış */ }
      this.#send(HOLD_CONTROL, 1);
      this.node.classList.add('is-held');
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      this.node.addEventListener(type, (event) => { if (event.pointerId === this.#pointer) this.#letGo(); });
    }
    document.addEventListener('visibilitychange', this.#release);
    window.addEventListener('blur', this.#release);
  }

  update({ title, text }) {
    this.#title.textContent = title;
    this.#text.textContent = text;
  }

  destroy() {
    document.removeEventListener('visibilitychange', this.#release);
    window.removeEventListener('blur', this.#release);
  }

  #letGo() {
    if (this.#pointer === null) return;
    this.#pointer = null;
    this.#send(HOLD_CONTROL, 0);
    this.node.classList.remove('is-held');
  }
}

const STYLE = `
  .bid { display: grid; gap: .8rem; }
  .bid__amount { font: 700 1.25rem/1 var(--display); font-variant-numeric: tabular-nums; }
  .bid__amount b { font-size: clamp(3rem, 20cqmin, 6rem); }
  .pp .bid__slider { -webkit-appearance: none; appearance: none; width: 100%; height: 3.25rem; margin: 0; background: transparent; }
  .bid__slider::-webkit-slider-runnable-track { height: .7rem; border-radius: 1rem; background: var(--ink); }
  .bid__slider::-moz-range-track { height: .7rem; border-radius: 1rem; background: var(--ink); }
  .bid__slider::-webkit-slider-thumb { -webkit-appearance: none; width: 2.75rem; height: 2.75rem; margin-top: -1.025rem; border: .3rem solid var(--ink); border-radius: 50%; background: var(--paper); }
  .bid__slider::-moz-range-thumb { box-sizing: border-box; width: 2.75rem; height: 2.75rem; border: .3rem solid var(--ink); border-radius: 50%; background: var(--paper); }
  .bid__slider:disabled { opacity: .4; }
  .bid__steps { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: .5rem; }
  .bid__step { min-height: 3rem; border: .2rem solid var(--ink); border-radius: .7rem; background: transparent; color: var(--ink); font: 700 1.125rem/1 var(--display); }
  .bid__step:disabled { opacity: .35; }
  .bid .pp__ready { justify-self: stretch; }

  @container (max-height: 33rem) {
    .bid { gap: .45rem; }
    .pp .bid__slider { height: 2.75rem; }
    .bid__amount b { font-size: 2.75rem; }
  }

  .hold { flex: 1; display: grid; place-content: center; gap: .75rem; padding: 1.5rem; border: .35rem dashed var(--ink); border-radius: 2rem; }
  .hold.is-held { border-style: solid; background: var(--ink); color: var(--paper); }

  @container (orientation: landscape) {
    .bid { grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: .3rem 1rem; }
    .bid > * { grid-column: 1 / -1; }
    .bid > .bid__amount { grid-column: 1; }
    .bid > .bid__slider { grid-column: 2 / -1; }
    .bid > .bid__steps { grid-column: 1 / 3; }
    .bid > .pp__ready { grid-column: 3; min-width: 13rem; min-height: 3rem; }
    .bid__amount b { font-size: clamp(2rem, 14cqmin, 5rem); }
  }
`;

export default createPad({ views: { [BID_STATE]: BidView, [HOLD_STATE]: HoldView }, style: STYLE });
