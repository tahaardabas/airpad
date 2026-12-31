/** Geri sayım ve kum görüntüsü. Ana ekran da telefon da aynı sınıfı kullanır. */
import { h } from '../_shared/ui.js';

export const TIMER_STATE = Object.freeze({
  IDLE: 'idle', RUNNING: 'running', PAUSED: 'paused', FINISHED: 'finished',
});

/** Bitiş anına göre sayar; saniye saniye eksiltmediği için kaymaz. DOM'a dokunmaz. */
export class Countdown {
  #state = TIMER_STATE.IDLE;
  #totalTime;
  #left;          // Durduğu anda kalan süre (sn)
  #endTime = 0;   // Çalışırken bitiş anı (performance.now, ms)
  #timer = null;
  #finishHandlers = new Set();
  #changeHandlers = new Set();

  constructor(totalTime = 60) {
    this.#totalTime = totalTime;
    this.#left = totalTime;
  }

  get state() { return this.#state; }
  get totalTime() { return this.#totalTime; }
  get timeLeft() {
    if (this.#state !== TIMER_STATE.RUNNING) return this.#left;
    return Math.max(0, (this.#endTime - performance.now()) / 1000);
  }

  start(seconds = this.#totalTime) {
    this.#totalTime = seconds;
    this.#run(seconds);
  }

  pause() {
    if (this.#state === TIMER_STATE.RUNNING) this.#stop(TIMER_STATE.PAUSED, this.timeLeft);
  }

  resume() {
    if (this.#state === TIMER_STATE.PAUSED) this.#run(this.#left);
  }

  reset(seconds = this.#totalTime) {
    this.#totalTime = seconds;
    this.#stop(TIMER_STATE.IDLE, seconds);
  }

  /** Başka bir cihazdaki sayacın durumunu alır. */
  sync({ state, totalTime, timeLeft }) {
    this.#totalTime = totalTime;
    if (state === TIMER_STATE.RUNNING) this.#run(timeLeft);
    else this.#stop(state, timeLeft);
  }

  /** @returns {() => void} Dinlemeyi bırakan işlev */
  onFinish(handler) { return listen(this.#finishHandlers, handler); }
  onChange(handler) { return listen(this.#changeHandlers, handler); }

  destroy() {
    clearTimeout(this.#timer);
    this.#finishHandlers.clear();
    this.#changeHandlers.clear();
  }

  #run(seconds) {
    this.#endTime = performance.now() + seconds * 1000;
    this.#state = TIMER_STATE.RUNNING;
    this.#schedule();
    this.#changed();
  }

  #stop(state, left) {
    clearTimeout(this.#timer);
    this.#left = left;
    this.#state = state;
    this.#changed();
  }

  #schedule() {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      // Zamanlayıcı birkaç ms erken uyanabilir; süre gerçekten dolmadan bitirme.
      if (this.timeLeft > 0) {
        this.#schedule();
        return;
      }
      this.#stop(TIMER_STATE.FINISHED, 0);
      for (const handler of [...this.#finishHandlers]) handler();
    }, this.timeLeft * 1000);
  }

  #changed() {
    for (const handler of [...this.#changeHandlers]) handler();
  }
}

function listen(handlers, handler) {
  handlers.add(handler);
  return () => handlers.delete(handler);
}

const WAVE = 10;            // Kum yüzeyinin dalgası (px)
const GRAINS_PER_SECOND = 300;
const SAND = '#f97316';
const GRAIN = '#fb923c';
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Geri sayımın kum görüntüsü: süre ilerledikçe tabandan yükselir, sayarken tepeden tane düşer. */
export class SandTimer extends Countdown {
  visible = true;
  #canvas = h('canvas');
  #context = this.#canvas.getContext('2d');
  #resize = new ResizeObserver(() => this.#fit());
  #frame = null;
  #lastFrame = 0;
  #grains = [];
  #owed = 0; // Bir kareye tam sığmayan tane payı
  #width = 0;
  #height = 0;
  #calm = reducedMotion();

  /** @param {{ container: HTMLElement, totalTime?: number }} options  container konumlandırılmış bir kutu olmalı */
  constructor({ container, totalTime }) {
    super(totalTime);
    this.#canvas.style.cssText = 'position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none;';
    container.append(this.#canvas);
    this.#resize.observe(this.#canvas);
    this.#fit();
    this.#frame = requestAnimationFrame((time) => this.#draw(time));
  }

  destroy() {
    super.destroy();
    cancelAnimationFrame(this.#frame);
    this.#resize.disconnect();
    this.#canvas.remove();
  }

  #fit() {
    const scale = window.devicePixelRatio || 1;
    this.#width = this.#canvas.clientWidth;
    this.#height = this.#canvas.clientHeight;
    this.#canvas.width = Math.round(this.#width * scale);
    this.#canvas.height = Math.round(this.#height * scale);
    this.#context.setTransform(scale, 0, 0, scale, 0, 0);
  }

  #draw(time) {
    this.#frame = requestAnimationFrame((next) => this.#draw(next));
    // Sekme arkadayken biriken süre tek karede tane yağmuruna dönüşmesin.
    const elapsed = Math.min(0.05, (time - this.#lastFrame) / 1000);
    this.#lastFrame = time;
    const context = this.#context;
    context.clearRect(0, 0, this.#width, this.#height);
    if (!this.visible) {
      this.#grains = [];
      return;
    }
    const gone = this.totalTime > 0 ? 1 - this.timeLeft / this.totalTime : 0;
    const floor = this.#height * (1 - gone);
    if (gone > 0) this.#drawHeap(floor, gone, time);
    if (!this.#calm) this.#drawGrains(floor, elapsed);
  }

  #drawHeap(floor, gone, time) {
    // Boşken ve tamamen doluyken dalga sönsün; kenarda açıklık kalmasın.
    const height = this.#calm ? 0 : WAVE * Math.min(1, gone * 20, (1 - gone) * 20);
    const wave = Math.sin(time * 0.002) * height;
    const width = this.#width;
    const context = this.#context;
    context.fillStyle = SAND;
    context.beginPath();
    context.moveTo(0, this.#height);
    context.lineTo(width, this.#height);
    context.lineTo(width, floor + wave);
    context.bezierCurveTo(width * 0.7, floor - wave, width * 0.3, floor + wave, 0, floor - wave);
    context.fill();
  }

  #drawGrains(floor, elapsed) {
    if (this.state === TIMER_STATE.RUNNING) {
      this.#owed += GRAINS_PER_SECOND * elapsed;
      for (; this.#owed >= 1; this.#owed -= 1) {
        this.#grains.push({
          x: Math.random() * this.#width,
          y: -10,
          vx: (Math.random() - 0.5) * 120,
          vy: 300 + Math.random() * 300,
          size: 2 + Math.random() * 3,
          depth: Math.random() * 20,
        });
      }
    }
    const context = this.#context;
    context.fillStyle = GRAIN;
    this.#grains = this.#grains.filter((grain) => {
      grain.x += grain.vx * elapsed;
      grain.y += grain.vy * elapsed;
      if (grain.y >= floor + grain.depth) return false;
      context.beginPath();
      context.arc(grain.x, grain.y, grain.size, 0, Math.PI * 2);
      context.fill();
      return true;
    });
  }
}
