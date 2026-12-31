/** Senkron Buzzer, telefon: ekranın tamamı tek bir düğmedir. Göz ana ekranda olacağı için üstünde ipucu yazmaz. */
import { h } from '../_shared/ui.js';
import { createPad } from '../shared/party-pad.js';

/** Ana ekran -> telefon ekranı ve gönderdiği girdi: "<gördüğü işaret>:<o işaretten sonra geçen ms>" */
export const BUZZ_STATE = 'BUZZ_STATE';
export const BUZZ_CONTROL = 'buzz';

const LABEL = { open: 'Bas', pressed: 'Bastın', foul: 'Tuzak!', early: 'Erken!' };

class BuzzView {
  node = h('button', 'buzz');
  #label = h('b');
  #signal = null;
  #since = 0;
  #isPressed = false;

  constructor({ send }) {
    this.node.type = 'button';
    this.node.append(this.#label);
    const press = (event) => {
      if (this.#isPressed) return; // Çift basım ve ikinci parmak sayılmaz
      this.#isPressed = true;
      // Olayın kendi zamanı kullanılır; sayfa o an meşgulse gecikme oyuncuya yazılmaz.
      send(BUZZ_CONTROL, `${this.#signal}:${Math.max(0, Math.round(event.timeStamp - this.#since))}`);
      this.#draw('pressed');
    };
    this.node.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      if (event.button === 0) press(event);
    });
    this.node.addEventListener('keydown', (event) => { if ([' ', 'Enter'].includes(event.key)) press(event); });
  }

  update({ signal, state }) {
    if (signal !== this.#signal) {
      this.#signal = signal;
      this.#since = performance.now();
    }
    if (state !== 'open') this.#isPressed = true;
    this.#draw(state === 'open' && this.#isPressed ? 'pressed' : state);
  }

  #draw(state) {
    this.node.dataset.state = state;
    this.#label.textContent = LABEL[state];
  }
}

const STYLE = `
  .buzz { flex: 1; align-self: stretch; min-height: 0; display: grid; place-content: center; padding: 1rem; border: 0; border-radius: 2rem; background: var(--ink); color: var(--player); box-shadow: 0 .8rem 0 rgb(0 0 0 / .35); }
  .buzz b { font: 700 clamp(3rem, 24cqmin, 9rem)/1 var(--display); }
  .buzz:not([data-state='open']) b { font-size: clamp(2rem, 14cqmin, 6rem); }
  .buzz:not([data-state='open']) { translate: 0 .6rem; box-shadow: 0 .2rem 0 rgb(0 0 0 / .35); }
  .buzz[data-state='foul'], .buzz[data-state='early'] { background: transparent; box-shadow: inset 0 0 0 .5rem var(--ink); color: var(--ink); }
`;

export default createPad({ views: { [BUZZ_STATE]: BuzzView }, style: STYLE });
