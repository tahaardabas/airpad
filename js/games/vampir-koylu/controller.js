/**
 * Vampir Köylü, telefon: ana ekranın gönderdiği görünümü (VK_VIEW) çizer.
 *
 * Gizlilik kuralları burada uygulanır: rol yalnızca karta basılı tutulurken ekrandadır
 * (bırakılınca sayfadan silinir) ve gece uyuyan telefonun tamamı siyahtır.
 */
import { Narrator } from './narrator.js';
import { PASS, TEAM } from './roles.js';

const ACTIONS = {
  kill: { title: 'Kurbanı seçin', hint: 'Çoğunluk aynı kişide birleşince seçim kilitlenir.' },
  protect: { title: 'Kimi koruyacaksın?', confirm: 'koru' },
  inspect: { title: 'Kimin kimliğine bakacaksın?', confirm: 'bak' },
};

class Phone {
  #api;
  #root = h('div', 'vk-phone');
  #body = h('div', 'vk-phone__body');
  #backdrop = document.createElement('div');
  #themeColor = document.querySelector('meta[name="theme-color"]');
  #dayColor;
  #narrator = new Narrator();
  #view = null;
  #drawn = null;
  #selected = null;   // Doktor ve kahinin henüz onaylamadığı seçim
  #seenRole = false;
  #timeNode = null;
  #endsAt = null;
  #clock = setInterval(() => this.#showTime(), 250);
  #hideRole = () => {};
  #onHide = () => this.#hideRole();
  #onTouch = () => this.#narrator.unlock();

  constructor(api) {
    this.#api = api;
    this.#dayColor = this.#themeColor?.content;
    this.#root.append(h('style', '', STYLE), this.#body);
    api.container.append(this.#root);

    // Üstteki bağlantı çubuğu dahil tüm ekranı kaplar. Sayfanın en başına konur ki
    // platformun "bağlantı koptu" uyarısı yine üstünde görünebilsin.
    this.#backdrop.style.cssText = 'position: fixed; inset: 0; background: #000; touch-action: none;';
    this.#backdrop.hidden = true;
    this.#backdrop.dataset.vkBackdrop = '';
    document.body.prepend(this.#backdrop);

    document.addEventListener('visibilitychange', this.#onHide);
    window.addEventListener('blur', this.#onHide);
    // iPhone sesi parmak kalkınca, Android dokununca açar.
    for (const type of ['pointerdown', 'pointerup', 'touchend']) document.addEventListener(type, this.#onTouch);
    this.#body.append(h('p', 'vk-phone__text', 'Oyun hazırlanıyor.'));
  }

  destroy() {
    clearInterval(this.#clock);
    this.#narrator.destroy();
    this.#backdrop.remove();
    if (this.#themeColor) this.#themeColor.content = this.#dayColor;
    document.removeEventListener('visibilitychange', this.#onHide);
    window.removeEventListener('blur', this.#onHide);
    for (const type of ['pointerdown', 'pointerup', 'touchend']) document.removeEventListener(type, this.#onTouch);
  }

  receive(message) {
    if (message.type === 'VK_VIEW') this.#show(message.view);
    else if (message.type === 'VK_SAY') this.#narrator.play(message.text, message.tone);
    else if (message.type === 'VK_SIGNAL') this.#narrator.signal(message.tone);
    else if (message.type === 'VK_HUSH') this.#narrator.stop();
  }

  #show({ secondsLeft, ...view }) {
    this.#endsAt = secondsLeft === null ? null : Date.now() + secondsLeft * 1000;
    if (view.step !== this.#view?.step) this.#selected = null;
    if (view.screen === 'lobby') this.#seenRole = false;
    this.#view = view;

    // Yalnızca süre değiştiyse yeniden çizme: basılı tutulan rol kartı kapanmasın.
    const key = JSON.stringify(view);
    if (key !== this.#drawn) {
      this.#drawn = key;
      this.#draw();
    }
    this.#showTime();
  }

  #draw() {
    const { screen, night } = this.#view;
    this.#hideRole();
    this.#backdrop.hidden = !night;
    if (this.#themeColor) this.#themeColor.content = night ? '#000000' : this.#dayColor;
    this.#root.classList.toggle('is-night', night);
    this.#timeNode = null;

    const content = h('div', `vk-phone__body vk-phone__body--${screen}`);
    this.#screens[screen].call(this, content, this.#view);
    this.#body.replaceWith(content);
    this.#body = content;
  }

  #screens = {
    lobby(body) {
      body.append(title('Vampir Köylü'), text('Roller ana ekrandan dağıtılacak. Telefonunu kimseye gösterme.'));
    },

    reveal(body, { ready }) {
      const done = action(ready ? 'Hazırsın, diğerleri bekleniyor' : 'Rolümü gördüm, hazırım', () => this.#send('ready', '1'));
      done.disabled = ready || !this.#seenRole;
      body.append(this.#roleCard(() => { done.disabled = ready; }), done);
    },

    sleep() {}, // Tam siyah

    info(body, { text: message }) {
      body.append(text(message, 'vk-phone__lead'), this.#roleCard());
    },

    talk(body) {
      body.append(this.#timer(), text('Kim vampir? Konuşun, sorun, savunun.', 'vk-phone__lead'), this.#roleCard());
    },

    kill(body, view) { this.#drawTargets(body, view); },
    protect(body, view) { this.#drawTargets(body, view); },

    inspect(body, view) {
      if (!view.result) {
        this.#drawTargets(body, view);
        return;
      }
      const { name, isVampire } = view.result;
      const answer = h('p', 'vk-phone__answer', isVampire ? 'VAMPİR' : 'KÖYLÜ');
      answer.classList.toggle('is-vampire', isVampire);
      body.append(text(name, 'vk-phone__lead'), answer);
    },

    vote(body, { targets, chosen }) {
      const grid = this.#grid(targets, chosen, (id) => this.#send('vote', id));
      const pass = action(chosen === PASS ? 'Pas geçtin' : 'Pas geç', () => this.#send('vote', PASS));
      pass.classList.toggle('is-chosen', chosen === PASS);
      body.append(this.#heading('Kim elensin?'), grid, pass);
    },

    dead(body, { night }) {
      body.append(title('Elendin'), text(night ? 'Sessizce izle.' : 'Oy veremezsin. Bildiklerini kimseye söyleme.'));
    },

    spectator(body) {
      body.append(title('Oyun sürüyor'), text('Sonraki turda sen de katılacaksın.'));
    },

    over(body, { winner, won, roles }) {
      const list = h('ul', 'vk-phone__roles');
      list.append(...roles.map(({ name, color, role }) => {
        const row = h('li', '', name);
        row.style.setProperty('--swatch', color);
        row.append(h('b', '', role));
        return row;
      }));
      body.append(
        title(winner === TEAM.VAMPIRES ? 'Vampirler kazandı' : 'Köylüler kazandı'),
        text(won === null ? 'Sonraki turda sen de varsın.' : won ? 'Senin takımın kazandı.' : 'Senin takımın kaybetti.'),
        list,
      );
    },
  };

  /** Gece seçimleri. Vampirinki anında gider, doktor ve kahininki onay ister (geri alınamaz). */
  #drawTargets(body, { screen, targets, chosen }) {
    const { title: heading, hint, confirm } = ACTIONS[screen];
    const locked = Boolean(confirm && chosen);
    const current = chosen ?? this.#selected;
    const grid = this.#grid(targets, current, (id) => {
      if (locked) return;
      if (!confirm) {
        this.#send('target', id);
      } else {
        this.#selected = id;
        this.#draw();
        this.#showTime();
      }
    });
    body.append(this.#heading(heading), grid);
    if (!confirm) {
      body.append(text(hint));
      return;
    }
    const name = targets.find((target) => target.id === current)?.name;
    const button = action(
      locked ? `${name} seçildi` : name ? `${name}: ${confirm}` : 'Önce birini seç',
      () => this.#send('target', this.#selected),
    );
    button.disabled = locked || !name;
    body.append(button);
  }

  #grid(targets, chosen, onChoose) {
    const grid = h('div', 'vk-phone__grid');
    grid.append(...targets.map(({ id, name, color, by }) => {
      const target = action(name, () => onChoose(id), 'vk-phone__target');
      target.style.setProperty('--swatch', color);
      target.classList.toggle('is-chosen', id === chosen);
      target.setAttribute('aria-pressed', String(id === chosen));
      if (by.length) target.append(h('small', '', `${by.join(', ')} seçti`));
      return target;
    }));
    return grid;
  }

  /** Rol, parmak kartın üstündeyken yazılır ve kalkınca silinir. */
  #roleCard(onSeen = () => {}) {
    const { role } = this.#view;
    const card = h('div', 'vk-phone__card');
    const hide = () => {
      card.classList.remove('is-open');
      card.replaceChildren(h('p', 'vk-phone__cardhint', 'Rolünü görmek için basılı tut'));
    };
    card.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      try { card.setPointerCapture(event.pointerId); } catch { /* parmak çoktan kalkmış */ }
      card.classList.add('is-open');
      card.replaceChildren(h('p', 'vk-phone__role', role.name), text(role.goal));
      if (role.mates.length) card.append(text(`Diğer vampirler: ${role.mates.join(', ')}`));
      this.#seenRole = true;
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      card.addEventListener(type, () => {
        if (!card.classList.contains('is-open')) return;
        hide();
        onSeen();
      });
    }
    this.#hideRole = hide;
    hide();
    return card;
  }

  #heading(label) {
    const head = h('header', 'vk-phone__head');
    head.append(title(label), this.#timer());
    return head;
  }

  #timer() {
    this.#timeNode = h('p', 'vk-phone__time');
    return this.#timeNode;
  }

  #showTime() {
    if (!this.#timeNode) return;
    const left = this.#endsAt === null ? null : Math.max(0, Math.ceil((this.#endsAt - Date.now()) / 1000));
    this.#timeNode.textContent = left === null ? '' : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  }

  /** Adım numarası, ana ekranın geç kalan eski seçimleri ayıklamasını sağlar. */
  #send(control, choice) {
    this.#api.sendInput(control, `${this.#view.step}:${choice}`);
  }
}

function action(label, onPress, className = 'vk-phone__action') {
  const button = h('button', className, label);
  button.type = 'button';
  button.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    if (!button.disabled) onPress();
  });
  return button;
}

function title(label) { return h('h1', 'vk-phone__title', label); }
function text(label, className = 'vk-phone__text') { return h('p', className, label); }

function h(tag, className, label) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (label !== undefined) node.textContent = label;
  return node;
}

const STYLE = `
  .vk-phone { --fg: var(--ink); --box: var(--ink); --boxfg: var(--paper); flex: 1; align-self: stretch; min-height: 0; display: flex; color: var(--fg); }
  .vk-phone.is-night { --fg: #9aa0b5; --box: #15171f; --boxfg: #c3c8da; }
  .vk-phone__body { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; justify-content: center; gap: .9rem; max-width: 60rem; margin: 0 auto; text-align: center; }
  .vk-phone__title { font-size: clamp(1.25rem, 6cqmin, 2rem); }
  .vk-phone__lead { font: 700 clamp(1.15rem, 5.5cqmin, 1.75rem)/1.3 var(--display); overflow-wrap: anywhere; }
  .vk-phone__time { font: 700 clamp(1.5rem, 8cqmin, 3rem)/1 var(--display); font-variant-numeric: tabular-nums; }
  .vk-phone__head { display: flex; align-items: center; justify-content: space-between; gap: 1rem; text-align: left; }
  .vk-phone__head .vk-phone__time { font-size: 1.5rem; }

  .vk-phone__card { display: grid; align-content: center; gap: .6rem; min-height: min(45cqh, 16rem); padding: 1.25rem; border-radius: 1.25rem; background: var(--box); color: var(--boxfg); }
  .vk-phone__card.is-open { background: var(--paper); color: var(--ink); }
  .vk-phone__body--info .vk-phone__card, .vk-phone__body--talk .vk-phone__card { min-height: min(32cqh, 11rem); }
  .vk-phone__cardhint { font-weight: 700; }
  .vk-phone__role { font: 700 clamp(2rem, 13cqmin, 4rem)/1 var(--display); }

  .vk-phone__action { flex: none; min-height: 3.25rem; padding: .6rem 1rem; border: 0; border-radius: .8rem; background: var(--box); color: var(--boxfg); font-weight: 700; }
  .vk-phone__action:disabled { opacity: .55; }
  .vk-phone__grid { flex: 0 1 auto; height: 100%; min-height: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-auto-rows: minmax(0, 4.5rem); align-content: center; gap: .5rem; }
  .vk-phone__target { min-width: 0; padding: .2rem .6rem; border: 0; border-left: .6rem solid var(--swatch); border-radius: .6rem; background: var(--box); color: var(--boxfg); font-size: clamp(.8125rem, 2.6cqh, 1rem); font-weight: 700; line-height: 1.1; overflow-wrap: anywhere; overflow: hidden; }
  .vk-phone__target small { display: block; overflow: hidden; font-size: .8125rem; font-weight: 400; white-space: nowrap; text-overflow: ellipsis; }
  .vk-phone__target.is-chosen, .vk-phone__action.is-chosen { background: var(--paper); color: var(--ink); }
  .is-night .vk-phone__target.is-chosen { background: #5d6380; color: #fff; }

  .vk-phone__answer { font: 700 clamp(2.5rem, 15cqmin, 5rem)/1 var(--display); color: #8fb7a0; }
  .vk-phone__answer.is-vampire { color: #d9776c; }

  .vk-phone__roles { min-height: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .3rem .5rem; margin: 0; padding: 0; list-style: none; text-align: left; }
  .vk-phone__roles li { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0 .5rem; padding: .25rem .6rem; border-left: .5rem solid var(--swatch); border-radius: .4rem; background: var(--box); color: var(--boxfg); font-size: clamp(.8125rem, 2.4cqh, .9375rem); line-height: 1.25; overflow-wrap: anywhere; }
  @container (orientation: landscape) {
    .vk-phone__grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
    .vk-phone__roles { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .vk-phone__body { gap: .6rem; }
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
