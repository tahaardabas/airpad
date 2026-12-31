/** Choose!, telefon: basılı tutulan ekran, kuradaki parmaktır. */
import { h } from '../_shared/ui.js';
import { DRAW_STATE } from './draw.js';

class Phone {
  #player;
  #sendInput;
  #pad = h('div', 'choose-phone');
  #title = h('p', 'choose-phone__title');
  #note = h('p', 'choose-phone__note');
  #pointer = null;
  #view = { state: DRAW_STATE.WAITING, count: 0, needed: 2, isIn: false, result: null };
  #release = () => this.#letGo();

  constructor({ container, player, sendInput }) {
    this.#player = player;
    this.#sendInput = sendInput;
    this.#pad.setAttribute('role', 'button');
    this.#pad.append(this.#title, this.#note);
    container.append(h('style', '', STYLE), this.#pad);

    this.#pad.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      if (this.#pointer !== null) return; // Aynı telefonda ikinci parmak ikinci bilet olmaz
      this.#pointer = event.pointerId;
      try { this.#pad.setPointerCapture(event.pointerId); } catch { /* parmak çoktan kalkmış */ }
      this.#sendInput('pick_ready', true);
      this.#draw();
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      this.#pad.addEventListener(type, (event) => { if (event.pointerId === this.#pointer) this.#letGo(); });
    }
    document.addEventListener('visibilitychange', this.#release);
    window.addEventListener('blur', this.#release);
    this.#draw();
  }

  destroy() {
    document.removeEventListener('visibilitychange', this.#release);
    window.removeEventListener('blur', this.#release);
  }

  receive(message) {
    if (message.type !== 'PICK_STATE') return;
    this.#view = message;
    this.#draw();
  }

  #letGo() {
    if (this.#pointer === null) return;
    this.#pointer = null;
    this.#sendInput('pick_ready', false);
    this.#draw();
  }

  #draw() {
    const { state, result } = this.#view;
    const isHeld = this.#pointer !== null;
    const won = Boolean(result?.winners.some(({ id }) => id === this.#player.id));
    this.#pad.classList.toggle('is-held', isHeld);
    this.#pad.classList.toggle('is-winner', state === DRAW_STATE.REVEALED && won);
    [this.#title.textContent, this.#note.textContent] = this.#words(isHeld, won);
  }

  #words(isHeld, won) {
    const { state, count, needed, isIn, wasCancelled, result } = this.#view;
    if (state === DRAW_STATE.REVEALED) {
      const again = isHeld ? 'Yeni kura için parmağını kaldırıp yeniden basılı tut.' : 'Yeni kura için basılı tut.';
      if (won) return ['Sen seçildin!', again];
      const names = result.winners.map(({ name }) => name).filter(Boolean);
      return [names.length ? `${new Intl.ListFormat('tr').format(names)} seçildi` : 'Kura bitti', again];
    }
    if (!isHeld) {
      if (state === DRAW_STATE.SELECTING) return ['Kura sürüyor', 'Sonraki kura için basılı tut.'];
      return ['Basılı tut', 'Kuraya girmek için parmağını ekranda tut.'];
    }
    if (!isIn) return ['Sıradasın', 'Sonraki kuraya gireceksin, bırakma.'];
    if (state === DRAW_STATE.SELECTING) return ['Seçiliyor', 'Bırakma!'];
    if (wasCancelled) return ['Baştan', 'Seçilen parmak kalktı. Bırakma!'];
    if (count < needed) return ['Kuradasın', `En az ${needed} kişi gerekiyor.`];
    return ['Kuradasın', `${count} kişi hazır. Bırakma!`];
  }
}

const STYLE = `
  .choose-phone { position: absolute; inset: 1rem; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: .75rem; padding: 1.5rem; border-radius: 2rem; background: var(--ink); color: var(--paper); text-align: center; }
  .choose-phone.is-held { background: #ff9800; color: var(--ink); }
  .choose-phone.is-winner { background: #ffffff; color: var(--ink); }
  .choose-phone__title { font: 700 clamp(1.75rem, 11cqmin, 4rem)/1.1 var(--display); overflow-wrap: anywhere; }
  .choose-phone__note { max-width: 22rem; font-size: 1.125rem; font-weight: 600; text-wrap: balance; }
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
