/**
 * Parti oyunlarının ortak kumandası. Ana ekranın gönderdiği üç ekranı çizer:
 *   VOTE_STATE  seçenekler ve kalan süre (voting-engine.js, playerMessage)
 *   TEXT_STATE  metin yazma (party-game.js, collectTexts)
 *   PARTY_INFO  { title, text, secret, button } başlık, açıklama, gizli bilgi ve varsa "Sonraki tur" düğmesi
 * Bunlar yetiyorsa oyunun controller.js dosyası şu satırdan ibarettir:
 *   export { partyPad as default } from '../shared/party-pad.js';
 * Oyuna özel ekran gerekiyorsa (party-game.js, phoneView) her tip için bir sınıf verilir:
 *   export default createPad({ views: { BID_STATE: BidView }, style });
 * Sınıf new View({ step, send, head }) ile kurulur ve şunları içerir:
 *   node               ekranın kök öğesi; aynı bekleme sürdükçe aynı kalır
 *   update(message)    ekranın yeni hâli
 *   receive(message)   (isteğe bağlı) ekranı değiştirmeyen ileti
 *   destroy()          (isteğe bağlı)
 */
import { button, h } from '../_shared/ui.js';
import { VOTE_CONTROL, VOTE_STATE } from './voting-engine.js';

/** Ana ekran -> telefon: oylama ve yazma dışındaki ekran. */
export const PARTY_INFO = 'PARTY_INFO';

/** "Sonraki tur" düğmesinin gönderdiği INPUT.control */
export const READY_CONTROL = 'ready';

/** Ana ekran -> telefon: metin yazma ekranı. */
export const TEXT_STATE = 'TEXT_STATE';

/** Yazılan metni gönderen INPUT.control */
export const TEXT_CONTROL = 'text';

const DRAFT_KEY = 'airpad.taslak';
const SHORT_TEXT = 30; // Bundan kısası tek satırlık kutuya sığar

class PartyPad {
  #sendInput;
  #root = h('div', 'pp');
  #time = h('p', 'pp__time');
  #endsAt = null;
  #clock = setInterval(() => this.#showTime(), 250);
  #writer = null;             // Açık yazma ekranı; başkaları metin gönderdikçe baştan çizilmez, klavye kapanmaz
  #views;
  #view = null;               // Açık olan oyuna özel ekran: { type, step, screen }
  #secret = new SecretKey();  // Parmak üstündeyken ekran değişse de açık kalabilsin diye tektir

  constructor({ container, sendInput }, views, style) {
    this.#sendInput = sendInput;
    this.#views = views;
    container.append(h('style', '', STYLE + style), this.#root);
  }

  destroy() {
    clearInterval(this.#clock);
    this.#closeView();
    this.#secret.destroy();
  }

  receive(message) {
    const View = this.#views[message.type];
    const draw = View ? this.#custom : { [VOTE_STATE]: this.#ballot, [TEXT_STATE]: this.#text, [PARTY_INFO]: this.#info }[message.type];
    if (!draw) {
      this.#view?.screen.receive?.(message);
      return;
    }
    if (!View) this.#closeView();
    // Telefonun saati ana ekranınkini tutmayabilir; bitiş anı değil kalan süre esas alınır.
    this.#endsAt = message.secondsLeft === null ? null : Date.now() + message.secondsLeft * 1000;
    this.#secret.update(message.secret ?? null);
    this.#root.classList.toggle('is-writing', message.type === TEXT_STATE);
    if (message.type !== TEXT_STATE) {
      this.#writer = null;
      clearDraft(); // Yazma bitti; eski taslak sonraki turda aynı soruya denk gelirse geri çıkmasın
    }
    this.#show(draw.call(this, message));
    this.#showTime();
  }

  /** Yerinde duran parçaya dokunmaz: söküp takmak yazılan kutunun odağını ve basılı parmağı düşürür. */
  #show(nodes) {
    const kept = new Set(nodes);
    for (const old of [...this.#root.children]) if (!kept.has(old)) old.remove();
    nodes.forEach((node, index) => {
      if (this.#root.children[index] !== node) this.#root.insertBefore(node, this.#root.children[index] ?? null);
    });
  }

  #head(question) {
    const head = h('header', 'pp__head');
    head.append(h('h1', 'pp__question', question), this.#time);
    return head;
  }

  #custom(message) {
    const { type, step } = message;
    if (this.#view?.type !== type || this.#view.step !== step) {
      this.#closeView();
      const screen = new this.#views[type]({
        step,
        send: (control, content) => this.#sendInput(control, `${step}:${content}`),
        head: (question) => this.#head(question),
      });
      this.#view = { type, step, screen };
    }
    this.#view.screen.update(message);
    return [this.#view.screen.node];
  }

  #closeView() {
    this.#view?.screen.destroy?.();
    this.#view = null;
  }

  #ballot({ step, question, note, options, choice, canVote, votedCount, voterCount }) {
    if (!options.length) return [h('h1', 'pp__title', 'Oylama sürüyor'), h('p', 'pp__text', 'Bu oylamada yer almıyorsun.')];
    const list = h('div', options.length === 2 ? 'pp__duel' : 'pp__grid');
    list.classList.toggle('has-choice', choice !== null);
    list.append(...options.map(({ id, label, color }) => {
      const isChosen = id === choice;
      const option = pressable(label, 'pp__option', () => this.#sendInput(VOTE_CONTROL, `${step}:${id}`));
      option.style.setProperty('--swatch', color ?? 'var(--paper)');
      option.classList.toggle('is-chosen', isChosen);
      option.setAttribute('aria-pressed', String(isChosen));
      option.disabled = !canVote;
      if (isChosen) option.append(h('small', '', 'Seçimin'));
      return option;
    }));
    const nodes = [this.#head(question), list, h('p', 'pp__text', `${votedCount}/${voterCount} oyuncu oy verdi`)];
    if (note) nodes.splice(1, 0, h('p', 'pp__note', note));
    return nodes;
  }

  #text(message) {
    if (this.#writer?.step !== message.step) {
      this.#writer = new Writer(message, this.#head(message.question), (text) => this.#sendInput(TEXT_CONTROL, `${message.step}:${text}`));
    }
    this.#writer.update(message);
    return message.secret ? [this.#writer.node, this.#secret.node] : [this.#writer.node];
  }

  #info({ step, title, text, secret, button: action }) {
    const nodes = [h('h1', 'pp__title', title)];
    if (text) nodes.push(h('p', 'pp__text', text));
    if (secret) nodes.push(this.#secret.node);
    if (action) {
      const ready = pressable(action.label, 'pp__ready', () => this.#sendInput(READY_CONTROL, `${step}:1`));
      ready.disabled = action.isReady;
      nodes.push(ready);
    }
    return nodes;
  }

  #showTime() {
    const left = this.#endsAt === null ? null : Math.max(0, Math.ceil((this.#endsAt - Date.now()) / 1000));
    const text = left === null ? '' : String(left);
    if (this.#time.textContent !== text) this.#time.textContent = text;
  }
}

/** Tek bir metnin yazma ekranı: kutu, gönderilince de "Gönderildi" ve düzeltme düğmesi. */
class Writer {
  node = h('form', 'pp__writer');
  step;
  #parts;
  #hint;
  #draftId;
  #sent = null;
  #isEditing = true;

  constructor({ step, question, hint, placeholder, maxLength }, head, send) {
    this.step = step;
    this.#hint = hint;
    this.#draftId = `${step}|${question}`;
    const isShort = maxLength <= SHORT_TEXT;
    const field = h(isShort ? 'input' : 'textarea', 'pp__field');
    if (isShort) field.type = 'text';
    else field.rows = 3;
    Object.assign(field, { maxLength, placeholder, autocomplete: 'off', enterKeyHint: 'send', value: loadDraft(this.#draftId) });
    field.setAttribute('aria-label', question);
    const parts = {
      field,
      hint: h('p', 'pp__text'),
      error: h('p', 'pp__error'),
      submit: h('button', 'pp__ready', 'Gönder'),
      sent: h('p', 'pp__sent'),
      edit: button('Değiştir', 'pp__ready is-quiet', () => this.#edit()),
      count: h('p', 'pp__text'),
    };
    parts.error.setAttribute('role', 'alert');
    this.#parts = parts;
    this.node.append(head, parts.hint, field, parts.sent, parts.error, parts.submit, parts.edit, parts.count);

    field.addEventListener('input', () => {
      parts.submit.disabled = !field.value.trim();
      saveDraft(this.#draftId, field.value);
    });
    field.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault(); // Çok satırlı kutuda Enter yeni satır açmasın
      this.node.requestSubmit();
    });
    this.node.addEventListener('submit', (event) => {
      event.preventDefault();
      const text = field.value.trim();
      if (!text) return;
      send(text);
      this.#isEditing = text !== this.#sent; // Değiştirmeden gönderildiyse ana ekrandan yanıt gelmez
      this.#render();
    });
  }

  update({ text, error, doneCount, writerCount }) {
    if (text !== this.#sent) {
      this.#sent = text;
      this.#isEditing = text === null;
      if (text !== null) {
        clearDraft();
        this.#parts.field.blur();
      }
    }
    this.#parts.error.textContent = error ?? '';
    this.#parts.count.textContent = writerCount > 1 ? `${doneCount}/${writerCount} oyuncu gönderdi` : '';
    this.#render();
  }

  #edit() {
    this.#isEditing = true;
    this.#parts.field.value = this.#sent;
    this.#render();
    this.#parts.field.focus();
  }

  #render() {
    const { field, hint, submit, sent, edit } = this.#parts;
    const isEditing = this.#isEditing;
    field.hidden = !isEditing;
    submit.hidden = !isEditing;
    submit.disabled = !field.value.trim();
    sent.hidden = isEditing;
    edit.hidden = isEditing;
    sent.textContent = this.#sent ?? '';
    hint.textContent = isEditing ? this.#hint : 'Gönderildi. Süre bitene kadar değiştirebilirsin.';
  }
}

/** Gizli bilgi: yalnızca basılı tutulurken yazıya dökülür, parmak kalkınca sayfadan silinir. */
class SecretKey {
  node = h('button', 'pp__secret');
  #secret = null;
  #isOpen = false;
  #close = () => this.#toggle(false);

  constructor() {
    this.node.type = 'button';
    this.node.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      this.#toggle(true);
    });
    this.node.addEventListener('keydown', (event) => { if ([' ', 'Enter'].includes(event.key)) this.#toggle(true); });
    this.node.addEventListener('keyup', this.#close);
    this.node.addEventListener('blur', this.#close);
    // Parmak düğmenin dışında kalkarsa da kapansın.
    for (const type of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(type, this.#close);
    document.addEventListener('visibilitychange', this.#close);
  }

  destroy() {
    for (const type of ['pointerup', 'pointercancel', 'blur']) window.removeEventListener(type, this.#close);
    document.removeEventListener('visibilitychange', this.#close);
  }

  update(secret) {
    this.#secret = secret;
    if (!secret) this.#isOpen = false;
    this.#render();
  }

  #toggle(isOpen) {
    if (this.#isOpen === isOpen) return;
    this.#isOpen = isOpen;
    this.#render();
  }

  #render() {
    const secret = this.#secret;
    const isShown = Boolean(secret) && (this.#isOpen || !secret.isHeld);
    this.node.classList.toggle('is-open', isShown);
    if (isShown) this.node.replaceChildren(h('small', '', secret.label), h('b', '', secret.text));
    else this.node.replaceChildren(h('span', '', 'Kelimeni görmek için basılı tut'));
  }
}

/**
 * Parmak değer değmez çalışır: başka birinin oyu gelip ekran yeniden çizilirse, parmak kalkana kadar
 * beklenen bir "click" kaybolurdu. Klavye basışı ise yalnızca "click" üretir (detail = 0).
 */
export function pressable(label, className, onPress) {
  const node = h('button', className, label);
  node.type = 'button';
  node.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || node.disabled) return;
    event.preventDefault();
    onPress();
  });
  node.addEventListener('click', (event) => { if (event.detail === 0) onPress(); });
  return node;
}

// Yazılıp gönderilmemiş metin: bağlantı kopunca kumanda baştan kurulur, sayfa da yenilenebilir.
function loadDraft(id) {
  try {
    const draft = JSON.parse(sessionStorage.getItem(DRAFT_KEY));
    return draft?.id === id ? draft.text : '';
  } catch {
    return '';
  }
}

function saveDraft(id, text) {
  try {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ id, text }));
  } catch {
    // Depolama kapalıysa taslak yalnızca kutuda durur.
  }
}

function clearDraft() {
  try {
    sessionStorage.removeItem(DRAFT_KEY);
  } catch {
    // Depolama kapalıysa silinecek taslak da yoktur.
  }
}

const STYLE = `
  .pp { flex: 1; align-self: stretch; min-height: 0; display: flex; flex-direction: column; justify-content: center; gap: .9rem; width: 100%; max-width: 60rem; margin: 0 auto; color: var(--ink); text-align: center; }
  .pp [hidden], .pp p:empty { display: none; }
  .pp__title { font-size: clamp(1.6rem, 9cqmin, 3rem); line-height: 1.15; text-wrap: balance; overflow-wrap: anywhere; }
  .pp__text { font-size: 1.125rem; font-weight: 600; text-wrap: balance; overflow-wrap: anywhere; }
  .pp__head { display: flex; align-items: center; justify-content: space-between; gap: 1rem; text-align: left; }
  .pp__question { font-size: clamp(1.05rem, 5cqmin, 1.6rem); overflow-wrap: anywhere; }
  .pp__time { min-width: 2ch; font: 700 clamp(1.75rem, 10cqmin, 3rem)/1 var(--display); font-variant-numeric: tabular-nums; text-align: right; }
  .pp .pp__time:empty { display: block; }
  .pp__note { padding: .5rem .8rem; border: .15rem solid var(--ink); border-radius: .6rem; font-weight: 600; text-align: left; }

  .pp__option { position: relative; min-width: 0; border: 0; color: var(--paper); font-weight: 700; line-height: 1.15; overflow: hidden; overflow-wrap: anywhere; }
  .pp__option small { display: block; font-size: .8125rem; font-weight: 600; }

  .pp__duel { flex: 1; min-height: 0; display: grid; grid-template-rows: repeat(2, minmax(0, 1fr)); gap: .75rem; }
  .pp__duel .pp__option { padding: .75rem 1rem; border: .35rem solid var(--ink); border-radius: 1.25rem; background: var(--swatch); color: var(--ink); font: 700 clamp(1.25rem, 8.5cqmin, 2.75rem)/1.15 var(--display); }
  .pp__duel small { margin-top: .5rem; font: 600 1rem/1.2 var(--text); }
  .pp__duel.has-choice .pp__option:not(.is-chosen) { background: var(--ink); color: var(--swatch); }

  .pp__grid { flex: 0 1 auto; height: 100%; min-height: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-auto-rows: minmax(0, 7.5rem); align-content: center; gap: .5rem; }
  .pp__grid .pp__option { padding: .2rem .6rem; border-left: .7rem solid var(--swatch); border-radius: .6rem; background: var(--ink); font-size: clamp(.875rem, 3cqh, 1.375rem); }
  .pp__grid .pp__option.is-chosen { background: var(--paper); color: var(--ink); }

  .pp__ready { align-self: center; min-width: min(18rem, 80cqw); min-height: 3.75rem; padding: .6rem 1.25rem; border: 0; border-radius: .9rem; background: var(--ink); color: var(--paper); font-size: 1.125rem; font-weight: 700; }
  .pp__ready:disabled, .pp__ready.is-quiet { background: transparent; box-shadow: inset 0 0 0 .2rem var(--ink); color: var(--ink); }

  /* Klavye ekranın alt yarısını kapatır; yazma ekranı bu yüzden yukarıdan başlar. */
  .pp.is-writing { justify-content: flex-start; }
  .pp__writer { display: grid; gap: .75rem; }
  .pp .pp__field { -webkit-user-select: text; user-select: text; touch-action: manipulation; width: 100%; padding: .75rem 1rem; border: 0; border-radius: .8rem; background: var(--ink); color: var(--paper); font: 600 1.25rem/1.35 var(--text); resize: none; }
  .pp__field::placeholder { color: var(--mute); opacity: 1; }
  .pp__writer .pp__ready { justify-self: stretch; }
  .pp__writer .pp__text { text-align: left; }
  .pp__sent { padding: .75rem 1rem; border-radius: .8rem; background: var(--paper); font-size: 1.25rem; font-weight: 600; text-align: left; overflow-wrap: anywhere; }
  .pp__error { font-weight: 700; text-align: left; }
  .pp__error::before { content: '! '; }

  .pp__secret { flex: 0 1 auto; align-self: stretch; min-height: min(11rem, 34cqh); display: grid; place-content: center; gap: .25rem; padding: .75rem 1rem; border: .2rem dashed var(--ink); border-radius: 1.25rem; background: transparent; color: var(--ink); }
  .pp__secret span { font-size: 1.125rem; font-weight: 700; }
  .pp__secret small { font-size: 1rem; font-weight: 600; }
  .pp__secret b { font: 700 clamp(1.75rem, 11cqmin, 3.5rem)/1.1 var(--display); overflow-wrap: anywhere; }
  .pp__secret.is-open { border-style: solid; background: var(--ink); color: var(--paper); }

  @container (orientation: landscape) {
    .pp { gap: .6rem; }
    .pp__duel { grid-template: minmax(0, 1fr) / repeat(2, minmax(0, 1fr)); }
    .pp__grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
    .pp__secret { min-height: 4.5rem; }
    .pp__writer { grid-template-columns: minmax(0, 1fr) auto; grid-auto-flow: dense; gap: .5rem .75rem; }
    .pp__writer > * { grid-column: 1 / -1; }
    .pp__writer > .pp__field, .pp__writer > .pp__sent { grid-column: 1; }
    .pp__writer > .pp__ready { grid-column: 2; min-width: 9rem; }
  }
`;

/** @param {{ views?: Record<string, Function>, style?: string }} [own]  Oyuna özel ekranlar: ileti tipi -> sınıf */
export function createPad({ views = {}, style = '' } = {}) {
  let pad = null;
  return {
    init(api) { pad = new PartyPad(api, views, style); },
    onMessage(message) { pad?.receive(message); },
    destroy() {
      pad?.destroy();
      pad = null;
    },
  };
}

export const partyPad = createPad();
