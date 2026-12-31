/**
 * Kuranın ekranı: dokunan parmakları ve telefonlarında basılı tutan oyuncuları daire olarak çizer.
 */
import { pickResult } from '../_shared/signals.js';
import { h } from '../_shared/ui.js';
import { DRAW_STATE, Draw, MAX_TOUCHES } from './draw.js';

const TOUCH = 'touch:';
const INK = '#08191b';

export class FingerPicker {
  #draw;
  #root = h('div', 'picker');
  #canvas = h('canvas', 'picker__canvas');
  #context = this.#canvas.getContext('2d');
  #message = h('p', 'picker__message');
  #spots = new Map();  // id -> { x, y }; dokunuşta parmağın, telefonlarda dairedeki yer
  #width = 0;
  #height = 0;
  #frame = null;
  #ticker = null;
  #resize = new ResizeObserver(() => this.#fit());
  #listening = new AbortController();
  #pickHandlers = new Set();
  #changeHandlers = new Set();

  /**
   * @param {object} options
   * @param {HTMLElement} options.container  Konumlandırılmış bir kutu olmalı
   * Kura ayarları: idleMs, selectMs, allowMultipleWinners, winnerCount, cancelOnLift
   */
  constructor({ container, ...options }) {
    this.#draw = new Draw(options, {
      onChange: () => this.#changed(),
      onPick: () => { for (const handler of [...this.#pickHandlers]) handler(this.result); },
    });
    this.#root.append(h('style', '', STYLE), this.#canvas, this.#message);
    container.append(this.#root);
    this.#listen();
    this.#resize.observe(this.#root);
    this.#fit();
    this.#changed();
    this.#frame = requestAnimationFrame(() => this.#paint());
    // Kura çizimden ayrı ilerler; ekran arkadayken de takılmaz.
    this.#ticker = setInterval(() => this.#draw.update(performance.now()), 50);
  }

  get state() { return this.#draw.state; }
  get count() { return this.#draw.entries.length; }
  get needed() { return this.#draw.needed; }
  get wasCancelled() { return this.#draw.wasCancelled; }
  /** @returns {object|null} PICK_RESULT biçiminde sonuç */
  get result() {
    const { winners } = this.#draw;
    if (!winners.length) return null;
    const mode = winners[0].id.startsWith(TOUCH) ? 'touch' : 'phone';
    return pickResult(winners.map(({ id, name = null }) => ({ id, name })), mode);
  }

  includes(id) { return this.#draw.entries.some((entry) => entry.id === id); }

  /** Telefonunda basılı tutan oyuncu */
  press(entry) { return this.#draw.press(entry, performance.now()); }
  lift(id) { this.#draw.lift(id, performance.now()); }
  clear() { this.#draw.clear(performance.now()); }
  configure(options) { this.#draw.configure(options, performance.now()); }

  onPick(handler) {
    this.#pickHandlers.add(handler);
    return () => this.#pickHandlers.delete(handler);
  }

  onChange(handler) {
    this.#changeHandlers.add(handler);
    return () => this.#changeHandlers.delete(handler);
  }

  destroy() {
    this.#listening.abort();
    this.#resize.disconnect();
    clearInterval(this.#ticker);
    cancelAnimationFrame(this.#frame);
    this.#pickHandlers.clear();
    this.#changeHandlers.clear();
    this.#root.remove();
  }

  // --- Dokunuş ----------------------------------------------------------------------------------

  /** Yalnızca pointer olayları dinlenir. touch olayları da dinlenseydi aynı parmak iki kez sayılırdı. */
  #listen() {
    const { signal } = this.#listening;
    const on = (type, handler) => this.#canvas.addEventListener(type, handler, { signal });
    on('pointerdown', (event) => {
      if (event.button !== 0) return;
      const id = TOUCH + event.pointerId;
      const touches = this.#draw.heldIds.filter((held) => held.startsWith(TOUCH)).length;
      if (touches >= MAX_TOUCHES && !this.#draw.has(id)) return;
      try { this.#canvas.setPointerCapture(event.pointerId); } catch { /* parmak çoktan kalkmış */ }
      this.#place(id, event);
      this.#draw.press({ id }, performance.now());
    });
    on('pointermove', (event) => {
      const id = TOUCH + event.pointerId;
      if (this.#draw.has(id)) this.#place(id, event);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      on(type, (event) => this.#draw.lift(TOUCH + event.pointerId, performance.now()));
    }
    on('contextmenu', (event) => event.preventDefault()); // Uzun basınca menü açılmasın
  }

  #place(id, event) {
    const box = this.#canvas.getBoundingClientRect();
    this.#spots.set(id, { x: event.clientX - box.left, y: event.clientY - box.top });
  }

  // --- Durum --------------------------------------------------------------------------------------

  #changed() {
    this.#message.textContent = this.#messageText();
    for (const handler of [...this.#changeHandlers]) handler();
  }

  #messageText() {
    const { state, entries, winners, needed, wasCancelled } = this.#draw;
    if (state === DRAW_STATE.REVEALED) {
      const names = winners.map((winner) => winner.name).filter(Boolean);
      if (names.length < winners.length) return winners.length > 1 ? 'Büyüyen parmaklar seçildi!' : 'Büyüyen parmak seçildi!';
      return `${new Intl.ListFormat('tr').format(names)} seçildi!`;
    }
    if (state === DRAW_STATE.SELECTING) return 'Seçiliyor';
    if (wasCancelled) return 'Seçilen parmak kalktı, kura baştan başlıyor';
    if (state === DRAW_STATE.COUNTING) return `${entries.length} kişi hazır, bırakmayın`;
    if (entries.length) return `En az ${needed} kişi gerekiyor`;
    return 'Parmağını ekrana koy ya da telefonunda basılı tut';
  }

  // --- Çizim ----------------------------------------------------------------------------------------

  #fit() {
    const scale = window.devicePixelRatio || 1;
    this.#width = this.#root.clientWidth;
    this.#height = this.#root.clientHeight;
    this.#canvas.width = Math.round(this.#width * scale);
    this.#canvas.height = Math.round(this.#height * scale);
    this.#context.setTransform(scale, 0, 0, scale, 0, 0);
  }

  #paint() {
    this.#frame = requestAnimationFrame(() => this.#paint());
    const now = performance.now();
    this.#context.clearRect(0, 0, this.#width, this.#height);

    const { entries, winners, state } = this.#draw;
    const seated = entries.filter((entry) => !entry.id.startsWith(TOUCH));
    const base = Math.min(72, Math.max(30, Math.min(this.#width, this.#height) * 0.1));
    const { seats, gap } = seatsAround(this.#width, this.#height, seated.length, base * 1.7);
    const radius = Math.min(base, gap * 0.38); // Geri sayım halkaları da birbirine değmesin
    seated.forEach((entry, index) => this.#moveTo(entry.id, seats[index]));
    for (const id of this.#spots.keys()) {
      if (!entries.some((entry) => entry.id === id) && !this.#draw.has(id)) this.#spots.delete(id);
    }

    const progress = this.#draw.progress(now);
    entries.forEach((entry, index) => {
      const isTouch = entry.id.startsWith(TOUCH);
      const isWinner = winners.some((winner) => winner.id === entry.id);
      let size = isTouch ? base : radius;
      let alpha = 1;
      if (state === DRAW_STATE.SELECTING) size *= 1 + Math.sin(now * 0.012 + index * 1.7) * 0.06;
      if (state === DRAW_STATE.REVEALED && isWinner) size += size * 0.6 * easeOutBack(progress);
      if (state === DRAW_STATE.REVEALED && !isWinner) alpha = Math.max(0, 1 - progress * 2);
      if (alpha > 0) this.#drawCircle(entry, size, alpha, state === DRAW_STATE.COUNTING ? progress : 0);
    });
  }

  /** Yeni katılan yerine doğrudan oturur, eskiler yer açmak için kayar. */
  #moveTo(id, { x, y }) {
    const spot = this.#spots.get(id);
    if (!spot) {
      this.#spots.set(id, { x, y });
      return;
    }
    spot.x += (x - spot.x) * 0.15;
    spot.y += (y - spot.y) * 0.15;
  }

  #drawCircle(entry, size, alpha, countdown) {
    const spot = this.#spots.get(entry.id);
    if (!spot) return;
    const context = this.#context;
    context.save();
    context.globalAlpha = alpha;
    context.translate(spot.x, spot.y);
    context.beginPath();
    context.arc(0, 0, size, 0, Math.PI * 2);
    context.fillStyle = entry.color ?? '#ffffff';
    context.fill();
    context.lineWidth = size * 0.1;
    context.strokeStyle = '#ffffff';
    context.stroke();
    if (countdown > 0) {
      context.beginPath();
      context.arc(0, 0, size * 1.22, -Math.PI / 2, -Math.PI / 2 + countdown * Math.PI * 2);
      context.lineWidth = size * 0.12;
      context.lineCap = 'round';
      context.strokeStyle = INK;
      context.stroke();
    }
    if (entry.name) {
      context.fillStyle = INK;
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.font = '700 20px Onest, "Segoe UI", sans-serif';
      const lines = nameLines(entry.name);
      const widest = Math.max(...lines.map((line) => context.measureText(line).width));
      const fit = Math.min(size * 0.5, (20 * size * 1.65) / widest);
      context.font = `700 ${fit}px Onest, "Segoe UI", sans-serif`;
      lines.forEach((line, index) => context.fillText(line, 0, (index - (lines.length - 1) / 2) * fit * 1.1));
    }
    context.restore();
  }
}

/**
 * Telefondakileri ekranın çevresindeki elipse, aralarındaki yol eşit olacak biçimde dizer.
 * Eşit açı kullanılsaydı geniş ekranda sağdakiler ve soldakiler üst üste binerdi.
 * margin, kazananın büyüyen dairesi kenardan taşmasın diye bırakılan paydır.
 */
function seatsAround(width, height, count, margin) {
  if (!count) return { seats: [], gap: Infinity };
  const start = count === 2 ? Math.PI : -Math.PI / 2; // İki kişi karşılıklı, soldan sağa oturur
  const steps = 360;
  const radiusX = Math.min(width * 0.38, width / 2 - margin);
  const radiusY = Math.min(height * 0.34, height / 2 - margin);
  const points = Array.from({ length: steps + 1 }, (_, step) => {
    const angle = start + (step / steps) * Math.PI * 2;
    return { x: width / 2 + Math.cos(angle) * radiusX, y: height / 2 + Math.sin(angle) * radiusY };
  });
  const distances = [0];
  for (let i = 1; i <= steps; i += 1) {
    distances.push(distances[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  }
  const gap = distances[steps] / count;
  const seats = Array.from({ length: count }, (_, index) => points[distances.findIndex((distance) => distance >= gap * index)]);
  return { seats, gap: count > 1 ? gap : Infinity };
}

/** Uzun ad, ortasına en yakın boşluktan iki satıra bölünür. */
function nameLines(name) {
  const spaces = [...name.matchAll(/ /g)].map(({ index }) => index);
  if (name.length <= 8 || !spaces.length) return [name];
  const middle = name.length / 2;
  const cut = spaces.reduce((best, index) => (Math.abs(index - middle) < Math.abs(best - middle) ? index : best));
  return [name.slice(0, cut), name.slice(cut + 1)];
}

function easeOutBack(t) {
  const overshoot = 1.70158;
  return 1 + (overshoot + 1) * (t - 1) ** 3 + overshoot * (t - 1) ** 2;
}

const STYLE = `
  .picker { position: absolute; inset: 0; overflow: hidden; display: grid; place-content: center; background: #ff9800; color: var(--ink); }
  .picker__canvas { position: absolute; inset: 0; width: 100%; height: 100%; touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
  .picker__message { position: relative; max-width: min(24ch, 52vw); font: 700 clamp(1.25rem, 4.6vh, 2.75rem)/1.2 var(--display); text-align: center; text-wrap: balance; overflow-wrap: anywhere; pointer-events: none; user-select: none; -webkit-user-select: none; }
`;
