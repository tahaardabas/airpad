/**
 * Kuranın durumu: kim basılı tutuyor, ne zaman başlıyor, kim seçildi.
 * Ekrana ve ağa dokunmaz; zaman dışarıdan verilir.
 */
export const DRAW_STATE = Object.freeze({
  WAITING: 'waiting',     // Parmak bekleniyor
  COUNTING: 'counting',   // Yeterli parmak var, geri sayım sürüyor
  SELECTING: 'selecting', // Seçim yapıldı, henüz açıklanmadı
  REVEALED: 'revealed',
});

export const MAX_TOUCHES = 10;
const RESULT_MS = 2500; // Sonuç en az bu kadar ekranda kalır

export class Draw {
  #options;
  #onChange;
  #onPick;
  #held = new Map();    // Basılı parmaklar: id -> { id, name, late }
  #state = DRAW_STATE.WAITING;
  #since = 0;           // Durumun ya da geri sayımın başladığı an
  #entries = [];        // Kuradakiler; açıklandıktan sonra parmaklar kalksa da ekranda kalır
  #winners = [];
  #cancelled = false;

  /**
   * @param {object} options  { idleMs, selectMs, allowMultipleWinners, winnerCount, cancelOnLift }
   * @param {{ onChange?: () => void, onPick?: (winners: object[]) => void }} handlers
   */
  constructor(options, { onChange = () => {}, onPick = () => {} } = {}) {
    this.#options = options;
    this.#onChange = onChange;
    this.#onPick = onPick;
  }

  get state() { return this.#state; }
  get entries() { return this.#entries; }
  get winners() { return this.#state === DRAW_STATE.REVEALED ? this.#winners : []; }
  get wasCancelled() { return this.#cancelled; }
  get winnerCount() {
    return this.#options.allowMultipleWinners ? Math.max(1, this.#options.winnerCount) : 1;
  }
  /** Herkes seçilecekse kura anlamsızdır. */
  get needed() { return this.winnerCount + 1; }

  progress(now) {
    const { idleMs, selectMs } = this.#options;
    if (this.#state === DRAW_STATE.COUNTING) return Math.min(1, (now - this.#since) / idleMs);
    if (this.#state === DRAW_STATE.SELECTING) return Math.min(1, (now - this.#since) / selectMs);
    if (this.#state === DRAW_STATE.REVEALED) return Math.min(1, (now - this.#since) / 400);
    return 0;
  }

  has(id) { return this.#held.has(id); }
  get heldIds() { return [...this.#held.keys()]; }

  /** @returns {boolean} Parmak zaten kayıtlıysa false; aynı parmak iki kez sayılmaz */
  press(entry, now) {
    if (this.#held.has(entry.id)) return false;
    const isOpen = this.#state === DRAW_STATE.WAITING || this.#state === DRAW_STATE.COUNTING;
    this.#held.set(entry.id, { ...entry, late: !isOpen });
    if (isOpen) {
      this.#entries = [...this.#held.values()];
      this.#restart(now);
    }
    return true;
  }

  lift(id, now) {
    if (!this.#held.delete(id)) return;
    if (this.#state === DRAW_STATE.REVEALED) return;
    const wasIn = this.#entries.some((entry) => entry.id === id);
    if (!wasIn) return;

    if (this.#state === DRAW_STATE.SELECTING) {
      const isChosen = this.#winners.some((winner) => winner.id === id);
      if (isChosen && !this.#options.cancelOnLift) return;
      if (isChosen) {
        this.#open(now, () => true);
        this.#cancelled = true;
        this.#onChange();
        return;
      }
      this.#entries = this.#entries.filter((entry) => entry.id !== id);
      this.#onChange();
      return;
    }
    this.#entries = this.#entries.filter((entry) => entry.id !== id);
    if (this.#entries.length < this.needed) this.#state = DRAW_STATE.WAITING;
    this.#onChange();
  }

  update(now) {
    const { idleMs, selectMs } = this.#options;
    const elapsed = now - this.#since;
    if (this.#state === DRAW_STATE.COUNTING && elapsed >= idleMs) {
      this.#select(now);
    } else if (this.#state === DRAW_STATE.SELECTING && elapsed >= selectMs) {
      this.#enter(DRAW_STATE.REVEALED, now);
      this.#onPick(this.#winners);
    } else if (this.#state === DRAW_STATE.REVEALED && elapsed >= RESULT_MS
      && [...this.#held.values()].some((entry) => entry.late)) {
      this.#open(now, (entry) => entry.late); // Sonuçtan sonra basanlarla yeni kura
    }
  }

  /** Sonucu siler. Basılı duran parmaklar yeni kuraya girer. */
  clear(now) {
    this.#open(now, () => true);
  }

  /** Ayar değişince geri sayım baştan başlar. */
  configure(options, now) {
    Object.assign(this.#options, options);
    if (this.#state === DRAW_STATE.WAITING || this.#state === DRAW_STATE.COUNTING) this.#restart(now);
  }

  #select(now) {
    this.#winners = pickSome(this.#entries, this.winnerCount);
    this.#cancelled = false;
    this.#enter(DRAW_STATE.SELECTING, now);
  }

  #open(now, stays) {
    this.#winners = [];
    this.#cancelled = false;
    this.#entries = [...this.#held.values()].filter(stays);
    for (const entry of this.#entries) entry.late = false;
    this.#restart(now);
  }

  #restart(now) {
    this.#enter(this.#entries.length >= this.needed ? DRAW_STATE.COUNTING : DRAW_STATE.WAITING, now);
  }

  #enter(state, now) {
    this.#state = state;
    this.#since = now;
    this.#onChange();
  }
}

/** Listeden birbirinden farklı en çok count öğe seçer. */
function pickSome(list, count) {
  const pool = [...list];
  return Array.from({ length: Math.min(count, pool.length) }, () => pool.splice(randomIndex(pool.length), 1)[0]);
}

/** Kura tahmin edilemesin diye Math.random yerine crypto kullanılır; sapmasız seçer. */
function randomIndex(size) {
  const limit = Math.floor(0x100000000 / size) * size;
  const buffer = new Uint32Array(1);
  do crypto.getRandomValues(buffer); while (buffer[0] >= limit);
  return buffer[0] % size;
}
