/**
 * Dinamik kumanda motoru: layoutConfig'i telefon ekranında çalışan bir kumandaya çevirir.
 *
 * Hazır düzenler ve gönderdikleri kontroller (hepsi true/false):
 *   buzzer             { label?, control? }                    -> control (varsayılan "buzz")
 *   left-right-action  { actions?: [{ control, label }] 1-2 }  -> left, right + aksiyonlar
 *   dpad-actions       { actions?: [{ control, label }] 1-2 }  -> up, down, left, right + aksiyonlar
 *   waiting            { message? }                            -> girdi yok
 *   custom             { ...oyuna özel alanlar }               -> oyunun controller.js dosyası belirler
 */

export const LAYOUT = Object.freeze({
  BUZZER: 'buzzer',
  LEFT_RIGHT_ACTION: 'left-right-action',
  DPAD_ACTIONS: 'dpad-actions',
  WAITING: 'waiting',
  CUSTOM: 'custom',
});

const DEFAULT_ACTIONS = {
  [LAYOUT.LEFT_RIGHT_ACTION]: [{ control: 'a', label: 'A' }],
  [LAYOUT.DPAD_ACTIONS]: [{ control: 'a', label: 'A' }, { control: 'b', label: 'B' }],
};

const DIRECTION_NAMES = { up: 'Yukarı', down: 'Aşağı', left: 'Sol', right: 'Sağ' };

/**
 * Eksik alanları tamamlar, hatalı düzeni açık bir mesajla reddeder.
 * DOM'a dokunmaz; ana ekran da manifest doğrularken kullanır.
 */
export function normalizeLayout(config) {
  if (config === null || typeof config !== 'object') throw new Error('layoutConfig bir nesne olmalı.');
  switch (config.type) {
    case LAYOUT.BUZZER:
      return { ...config, control: config.control ?? 'buzz', label: config.label ?? 'BAS' };
    case LAYOUT.LEFT_RIGHT_ACTION:
    case LAYOUT.DPAD_ACTIONS: {
      const actions = config.actions ?? DEFAULT_ACTIONS[config.type];
      const valid = Array.isArray(actions) && actions.length >= 1 && actions.length <= 2
        && actions.every((action) => typeof action?.control === 'string' && action.control);
      if (!valid) throw new Error(`"${config.type}" düzeninde actions 1 ya da 2 adet { control, label } içermeli.`);
      return { ...config, actions: actions.map(({ control, label }) => ({ control, label: label ?? control })) };
    }
    case LAYOUT.WAITING:
    case LAYOUT.CUSTOM:
      return { ...config };
    default:
      throw new Error(`Bilinmeyen kumanda düzeni: "${config.type}". Geçerli: ${Object.values(LAYOUT).join(', ')}.`);
  }
}

export class ControllerUI {
  #container;
  #sendInput;
  #vibrate;
  #loadCustomModule;
  #held = new Set();
  #custom = null;
  #inbox = null; // Özel kumanda yüklenirken gelen mesajlar; hazır olunca sırayla iletilir
  #waiting = null;
  #info = { name: '', statusText: '', playerCount: 0 };
  #version = 0;

  /**
   * @param {object} options
   * @param {HTMLElement} options.container
   * @param {(control: string, value: any) => void} options.sendInput
   * @param {(pattern: number|number[]) => void} options.vibrate
   * @param {(gameId: string) => Promise<object>} options.loadCustomModule
   */
  constructor({ container, sendInput, vibrate, loadCustomModule }) {
    this.#container = container;
    this.#sendInput = sendInput;
    this.#vibrate = vibrate;
    this.#loadCustomModule = loadCustomModule;
  }

  /** Kumandayı baştan çizer. Basılı kalan tuşlar önce bırakılır. */
  async render(layoutConfig, { gameId = null, player = null } = {}) {
    const version = this.#reset();
    try {
      const layout = normalizeLayout(layoutConfig);
      if (layout.type === LAYOUT.CUSTOM) await this.#renderCustom(layout, gameId, player, version);
      else this.#renderPreset(layout);
    } catch (error) {
      if (version !== this.#version) return;
      console.error('[AirPad kumanda] düzen çizilemedi:', error);
      this.#reset();
      this.#renderPreset({ type: LAYOUT.WAITING, message: 'Bu oyunun kumandası açılamadı. Ana ekrandan lobiye dönün.' });
    }
  }

  /** Bekleme ekranındaki isim, bağlantı durumu ve oyuncu sayısını tazeler. */
  updateInfo(info) {
    Object.assign(this.#info, info);
    if (!this.#waiting) return;
    this.#waiting.name.textContent = this.#info.name;
    this.#waiting.status.textContent = this.#info.statusText;
    this.#waiting.count.textContent = this.#info.playerCount > 1 ? `Lobide ${this.#info.playerCount} oyuncu var` : '';
  }

  /** Protokol dışı mesajları oyunun özel kumandasına iletir. */
  dispatch(message) {
    if (this.#inbox) {
      this.#inbox.push(message);
      return;
    }
    try {
      this.#custom?.onMessage?.(message);
    } catch (error) {
      console.error('[AirPad kumanda] onMessage hatası:', error);
    }
  }

  /** Telefon uygulamadan çıkınca ya da bağlantı kopunca takılı tuş kalmasın. */
  releaseAll() {
    for (const release of [...this.#held]) release();
  }

  #reset() {
    this.releaseAll();
    try {
      this.#custom?.destroy?.();
    } catch (error) {
      console.error('[AirPad kumanda] destroy hatası:', error);
    }
    this.#custom = null;
    this.#inbox = null;
    this.#waiting = null;
    this.#container.replaceChildren();
    return ++this.#version;
  }

  #renderPreset(layout) {
    const pad = element('div', `pad pad--${layout.type}`);
    if (layout.type === LAYOUT.BUZZER) {
      pad.append(this.#holdButton(layout, 'key key--round key--buzzer'));
    } else if (layout.type === LAYOUT.LEFT_RIGHT_ACTION) {
      pad.append(this.#directionPad(['left', 'right']), this.#actionCluster(layout.actions));
    } else if (layout.type === LAYOUT.DPAD_ACTIONS) {
      pad.append(this.#directionPad(['up', 'left', 'right', 'down']), this.#actionCluster(layout.actions));
    } else {
      const name = element('p', 'waiting__name');
      const status = element('p', 'waiting__status');
      const message = element('p', 'waiting__message', layout.message ?? 'Oyun ana ekrandan seçilecek. Telefonun hazır.');
      const count = element('p', 'waiting__count');
      pad.append(name, status, message, count);
      this.#waiting = { name, status, count };
    }
    this.#container.append(pad);
    this.updateInfo({});
  }

  async #renderCustom(layout, gameId, player, version) {
    this.#inbox = [];
    const module = await this.#loadCustomModule(gameId);
    if (version !== this.#version) return; // Yüklenirken başka düzene geçildi.
    const root = element('div', 'pad pad--custom');
    this.#container.append(root);
    this.#custom = module;
    await module.init({
      container: root,
      player,
      layoutConfig: layout,
      sendInput: this.#sendInput,
      vibrate: this.#vibrate,
    });
    if (version !== this.#version) return;
    const waiting = this.#inbox;
    this.#inbox = null;
    waiting.forEach((message) => this.dispatch(message));
  }

  #actionCluster(actions) {
    const cluster = element('div', `actions actions--${actions.length}`);
    // İlk aksiyon (A) sağ üstte, ikincisi (B) sol altta durur.
    cluster.append(...actions.map((action) => this.#holdButton(action, 'key key--round')));
    return cluster;
  }

  /** Basılı tutulabilen tuş. Birden çok parmak aynı tuştaysa son parmak kalkınca bırakılır. */
  #holdButton({ control, label }, className) {
    const button = element('button', className);
    const text = element('span', 'key__label', label);
    text.style.setProperty('--chars', label.length); // CSS yazıyı tuşa sığdırmak için kullanır
    button.append(text);
    button.type = 'button';
    button.dataset.control = control;
    const pointers = new Set();

    const release = () => {
      if (!pointers.size) return;
      pointers.clear();
      this.#held.delete(release);
      button.classList.remove('is-down');
      this.#sendInput(control, false);
    };
    const onUp = (event) => {
      if (!pointers.has(event.pointerId)) return;
      if (pointers.size > 1) pointers.delete(event.pointerId);
      else release();
    };

    button.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      capturePointer(button, event.pointerId);
      const wasUp = pointers.size === 0;
      pointers.add(event.pointerId);
      if (!wasUp) return;
      this.#held.add(release);
      button.classList.add('is-down');
      this.#sendInput(control, true);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(type, onUp);
    return button;
  }

  /**
   * Yön tuşları tek bir yüzeydir: parmak kalkmadan bir yönden diğerine kayabilir.
   * D-pad'de köşeler iki yönü birden basar.
   */
  #directionPad(directions) {
    const isFourWay = directions.length === 4;
    const surface = element('div', isFourWay ? 'dpad' : 'rocker');
    surface.setAttribute('role', 'group');
    surface.setAttribute('aria-label', 'Yön tuşları');
    const keys = new Map(directions.map((direction) => {
      const key = element('span', `key key--${direction}`);
      key.dataset.control = direction;
      key.setAttribute('aria-label', DIRECTION_NAMES[direction]);
      key.setAttribute('role', 'img');
      return [direction, key];
    }));
    surface.append(...keys.values());

    let activePointer = null;
    let active = new Set();

    const apply = (next) => {
      for (const direction of directions) {
        if (active.has(direction) === next.has(direction)) continue;
        keys.get(direction).classList.toggle('is-down', next.has(direction));
        this.#sendInput(direction, next.has(direction));
      }
      active = next;
    };
    const release = () => {
      activePointer = null;
      this.#held.delete(release);
      apply(new Set());
    };
    const track = (event) => {
      const box = surface.getBoundingClientRect();
      const x = ((event.clientX - box.left) / box.width) * 2 - 1;
      const y = ((event.clientY - box.top) / box.height) * 2 - 1;
      apply(isFourWay ? fourWay(x, y) : new Set([x < 0 ? 'left' : 'right']));
    };
    const onUp = (event) => { if (event.pointerId === activePointer) release(); };

    surface.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      capturePointer(surface, event.pointerId);
      activePointer = event.pointerId; // Son dokunan parmak geçerlidir.
      this.#held.add(release);
      track(event);
    });
    surface.addEventListener('pointermove', (event) => { if (event.pointerId === activePointer) track(event); });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) surface.addEventListener(type, onUp);
    return surface;
  }
}

/** Merkeze göre konumu (-1..1) 8 dilimden birine, yani bir ya da iki yöne çevirir. */
export function fourWay(x, y) {
  const directions = new Set();
  if (Math.hypot(x, y) < 0.2) return directions;
  const slice = Math.round(Math.atan2(y, x) / (Math.PI / 4)); // -4..4, 0 = sağ, 2 = aşağı
  if (Math.abs(slice) <= 1) directions.add('right');
  if (Math.abs(slice) >= 3) directions.add('left');
  if (slice >= 1 && slice <= 3) directions.add('down');
  if (slice <= -1 && slice >= -3) directions.add('up');
  return directions;
}

function capturePointer(target, pointerId) {
  try {
    target.setPointerCapture(pointerId);
  } catch {
    // Parmak bu arada kalktıysa tarayıcı hata verir; pointerup zaten gelecektir.
  }
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
