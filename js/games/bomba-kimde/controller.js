/** Bomba Kimde?, telefon: bomba sendeyken ekran bombanın kendisidir, dokununca devredilir. */
import { h } from '../_shared/ui.js';
import { READY_CONTROL, createPad, pressable } from '../shared/party-pad.js';

/** Ana ekran -> telefon: bombayı tutanın ekranı ve her tik-takta giden vuruş */
export const BOMB_STATE = 'BOMB_STATE';
export const BOMB_TICK = 'BOMB_TICK';

class BombView {
  node = h('div', 'bp');
  #bomb;
  #head;
  #category = null;

  constructor({ send, head }) {
    this.#head = head;
    this.#bomb = pressable('', 'bp__bomb', () => {
      this.#bomb.disabled = true;
      send(READY_CONTROL, 1);
    });
    this.#bomb.append(h('b', '', 'Bomba sende'), h('span', '', 'Cevapladım, devret'));
  }

  update({ category }) {
    if (category === this.#category) return;
    this.#category = category;
    this.node.replaceChildren(this.#head(category), this.#bomb);
  }

  receive({ type }) {
    if (type !== BOMB_TICK) return;
    this.#bomb.animate([{ scale: 1.05 }, { scale: 1 }], { duration: 180, easing: 'ease-out' });
  }
}

const STYLE = `
  .bp { flex: 1; min-height: 0; display: grid; grid-template-rows: auto minmax(0, 1fr); gap: .75rem; }
  .bp__bomb { justify-self: center; align-self: center; width: min(100%, 78cqh, 30rem); aspect-ratio: 1; max-height: 100%; display: grid; place-content: center; gap: .6rem; padding: 12%; border: 0; border-radius: 50%; background: var(--ink); color: var(--paper); box-shadow: inset 0 0 0 .5rem rgb(255 255 255 / .16); }
  .bp__bomb b { font: 700 clamp(1.4rem, 9cqmin, 2.75rem)/1.1 var(--display); }
  .bp__bomb span { font-size: clamp(1.05rem, 5cqmin, 1.5rem); font-weight: 700; color: var(--butter); }
  .bp__bomb:disabled { opacity: .55; }
  @container (orientation: landscape) {
    .bp { grid-template: minmax(0, 1fr) / minmax(0, 1fr) auto; align-items: center; }
    .bp__bomb { width: auto; height: min(100cqh, 100%); padding: 2rem; }
  }
`;

export default createPad({ views: { [BOMB_STATE]: BombView }, style: STYLE });
