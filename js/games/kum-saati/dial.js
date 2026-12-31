/** Süre kadranı: parmakla, fareyle ya da ok tuşlarıyla çevrilir. */
import { clockText } from '../_shared/ui.js';

const SVG = 'http://www.w3.org/2000/svg';
const CENTER = 100; // Çizim 200x200'lük bir alanda; ekrandaki boyut ne olursa olsun merkez hep ortadadır

export const MIN_SCALE = 30;
export const MAX_SCALE = 3600;

/** Kadran büyüdükçe adım da büyür; yoksa parmakla tam dakikayı tutturmak zorlaşır. */
function stepFor(maxSeconds) {
  if (maxSeconds <= 60) return 1;
  if (maxSeconds <= 300) return 5;
  if (maxSeconds <= 900) return 15;
  return 30;
}

export class Dial {
  element = draw('svg', { viewBox: '0 0 200 200', class: 'dial', role: 'slider', tabindex: 0, 'aria-label': 'Süre' });
  #progress = draw('circle', { cx: CENTER, cy: CENTER, r: 88, class: 'dial__progress', transform: `rotate(-90 ${CENTER} ${CENTER})` });
  #handle = draw('circle', { cx: CENTER, cy: CENTER - 88, r: 9, class: 'dial__handle' });
  #text = draw('text', { x: CENTER, y: CENTER, class: 'dial__text' });
  #max;
  #value;
  #pointer = null;

  constructor({ seconds, maxSeconds }) {
    const ticks = Array.from({ length: 60 }, (_, index) => {
      const angle = (index / 60) * Math.PI * 2;
      const inner = index % 5 ? 76 : 71;
      return `M${CENTER + Math.sin(angle) * inner} ${CENTER - Math.cos(angle) * inner}L${CENTER + Math.sin(angle) * 80} ${CENTER - Math.cos(angle) * 80}`;
    }).join('');
    this.element.append(
      draw('circle', { cx: CENTER, cy: CENTER, r: 88, class: 'dial__track' }),
      draw('path', { d: ticks, class: 'dial__ticks' }),
      this.#progress, this.#handle, this.#text,
    );
    this.element.addEventListener('pointerdown', (event) => this.#grab(event));
    this.element.addEventListener('pointermove', (event) => this.#turn(event));
    for (const type of ['pointerup', 'pointercancel']) this.element.addEventListener(type, () => { this.#pointer = null; });
    this.element.addEventListener('keydown', (event) => this.#press(event));
    this.#value = seconds;
    this.maxSeconds = maxSeconds;
  }

  get seconds() { return this.#value; }
  set seconds(value) {
    const step = stepFor(this.#max);
    this.#value = Math.min(this.#max, Math.max(Math.max(step, 5), Math.round(value / step) * step));
    this.#render();
  }

  get maxSeconds() { return this.#max; }
  set maxSeconds(value) {
    this.#max = Math.min(MAX_SCALE, Math.max(MIN_SCALE, value));
    this.seconds = this.#value;
  }

  #render() {
    const ratio = this.#value / this.#max;
    const circumference = 2 * Math.PI * this.#progress.r.baseVal.value;
    this.#progress.style.strokeDasharray = circumference;
    this.#progress.style.strokeDashoffset = circumference * (1 - ratio);
    this.#handle.setAttribute('transform', `rotate(${ratio * 360} ${CENTER} ${CENTER})`);
    this.#text.textContent = clockText(this.#value);
    this.element.setAttribute('aria-valuemin', Math.max(stepFor(this.#max), 5));
    this.element.setAttribute('aria-valuemax', this.#max);
    this.element.setAttribute('aria-valuenow', this.#value);
    this.element.setAttribute('aria-valuetext', clockText(this.#value));
  }

  #grab(event) {
    if (event.button !== 0 || this.#pointer !== null) return;
    this.#pointer = event.pointerId;
    try { this.element.setPointerCapture(event.pointerId); } catch { /* parmak çoktan kalkmış */ }
    this.seconds = this.#ratioAt(event) * this.#max;
  }

  #turn(event) {
    if (event.pointerId !== this.#pointer) return;
    const before = this.#value / this.#max;
    let ratio = this.#ratioAt(event);
    // Tepeden geçerken en uzundan en kısaya (ya da tersine) atlamasın, uçta dursun.
    if (before > 0.75 && ratio < 0.25) ratio = 1;
    else if (before < 0.25 && ratio > 0.75) ratio = 0;
    this.seconds = ratio * this.#max;
  }

  #ratioAt({ clientX, clientY }) {
    const box = this.element.getBoundingClientRect();
    const angle = Math.atan2(clientY - (box.top + box.height / 2), clientX - (box.left + box.width / 2));
    return ((angle / (Math.PI * 2)) + 1.25) % 1;
  }

  #press(event) {
    const step = stepFor(this.#max);
    const moves = {
      ArrowUp: step, ArrowRight: step, ArrowDown: -step, ArrowLeft: -step,
      PageUp: this.#max / 10, PageDown: -this.#max / 10, Home: -this.#max, End: this.#max,
    };
    if (!(event.key in moves)) return;
    event.preventDefault();
    this.seconds = this.#value + moves[event.key];
  }
}

function draw(tag, attributes) {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
}

export const DIAL_STYLE = `
  .dial { width: min(100%, 24rem, 52vh); aspect-ratio: 1; cursor: grab; touch-action: none; user-select: none; -webkit-user-select: none; border-radius: 50%; }
  .dial:active { cursor: grabbing; }
  .dial__track { fill: var(--well); stroke: var(--panel); stroke-width: 6; }
  .dial__ticks { stroke: var(--line); stroke-width: 1.2; }
  .dial__progress { fill: none; stroke: #f97316; stroke-width: 6; stroke-linecap: round; }
  .dial__handle { fill: var(--paper); stroke: #f97316; stroke-width: 4; }
  .dial__text { fill: var(--paper); font: 700 32px var(--display); text-anchor: middle; dominant-baseline: central; font-variant-numeric: tabular-nums; }
`;
