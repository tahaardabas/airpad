/** Senkron Buzzer kuralları: kural okunur, işaretler art arda gelir, doğru işarette en hızlı basan kazanır. */
import { TONE } from '../shared/narrator.js';
import { PartyGame } from '../shared/party-game.js';
import { BUZZ_CONTROL, BUZZ_STATE } from './controller.js';
import manifest from './manifest.js';
import { drawRule, drawSignals, ruleText } from './rules.js';

export const PHASE = Object.freeze({
  SETUP: 'SETUP',
  RULE_CUE: 'RULE_CUE',
  WINDOW: 'WINDOW',
  JUDGE: 'JUDGE',
  GAME_OVER: 'GAME_OVER',
});

/** Bir tuzağın ekranda kaldığı süre aralığı (ms) */
export const PACE = Object.freeze({ slow: [1500, 2800], normal: [1000, 2200], fast: [650, 1400] });

const BLANK_MS = [1500, 3500]; // Kuraldan sonraki boş ekran
const LIVE_SECONDS = 4;        // Doğru işarette kimse basmazsa
const LATE_MS = 600;           // İlk doğru basıştan sonra yavaş hatlar için beklenen süre
const HUMAN_MS = 120;          // Bundan hızlısı tepki değil tahmindir
const MAX_LAG = 300;           // İki ölçüm bundan fazla ayrılırsa telefonunkine güvenilmez

/**
 * Hattı yavaş olan geri kalmasın diye tepki süresi iki uçta da ölçülür. Telefon işareti geç öğrenir ve süresi
 * kısa çıkar; ana ekran basışı geç duyar ve süresi uzun çıkar. Ortaları gerçek süreye en yakın olandır.
 */
export function fairTime(phoneMs, hostMs) {
  const lag = hostMs - phoneMs;
  return lag >= 0 && lag <= MAX_LAG ? Math.round(hostMs - lag / 2) : hostMs;
}

export class BuzzerGame extends PartyGame {
  rule = null;
  signals = [];
  current = -1;         // Ekrandaki işaret; -1 boş ekran
  presses = new Map();  // id -> { isFoul, isEarly, ms, phoneMs, hostMs }. Her oyuncunun turdaki ilk basışı
  winners = [];
  #shownAt = 0;

  constructor({ deck, ...options }) { // Kurallar desteden değil rules.js dosyasından gelir
    super({ ...options, minPlayers: manifest.minPlayers, phases: { setup: PHASE.SETUP, over: PHASE.GAME_OVER } });
    this.refresh();
  }

  get signal() { return this.signals[this.current] ?? null; }
  /** Ekrandaki, basılması gereken işaret mi? */
  get isLive() { return this.phase === PHASE.WINDOW && this.current === this.signals.length - 1; }
  get ruleText() { return this.rule ? ruleText(this.rule) : ''; }

  /** Tur sonucu: önce hızlıdan yavaşa doğru basanlar, sonra tuzağa düşenler, sonra basmayanlar. */
  get results() {
    const order = ({ ms, isFoul }) => (isFoul ? 1e6 : ms ?? 2e6);
    return [...this.players.values()]
      .map((player) => ({ player, isFoul: false, ms: null, ...this.presses.get(player.id) }))
      .map((entry) => (entry.isFoul ? { ...entry, ms: null } : entry))
      .sort((a, b) => order(a) - order(b));
  }

  async playRound() {
    this.rule = drawRule({ allowReversed: this.settings.reversed });
    this.signals = drawSignals(this.rule, Math.floor(Math.random() * (this.settings.traps + 1)));
    this.current = -1;
    this.presses = new Map();
    this.winners = [];
    this.enter(PHASE.RULE_CUE);
    this.buzz([50]);
    await this.announce(`${this.ruleText}.`, TONE.START);

    this.phase = PHASE.WINDOW;
    for (this.current = -1; this.current < this.signals.length && !this.#isEveryoneOut; this.current += 1) {
      this.#shownAt = Date.now();
      const ms = this.isLive ? LIVE_SECONDS * 1000 : between(this.current < 0 ? BLANK_MS : PACE[this.settings.pace]);
      await this.pause({
        until: this.#shownAt + ms,
        isHidden: true,
        isDone: () => this.#isEveryoneOut || this.#correct.length > 0,
        settle: LATE_MS,
        isContinued: this.current >= 0, // Telefon yeni işareti geç alsa da basışı kaybolmasın
      });
      if (this.isLive) break;
    }

    const best = Math.min(...this.#correct.map(([, press]) => press.ms));
    this.winners = this.#correct.filter(([, press]) => press.ms === best).map(([id]) => this.players.get(id));
    this.addPoints(new Map([...this.presses].map(([id]) => [id, this.#gainOf(id)])));
    this.enter(PHASE.JUDGE);
    this.buzz([120, 60, 120], this.winners.map(({ id }) => id));
    await this.announce(this.summary, this.winners.length ? TONE.SUCCESS : TONE.FAIL);
    await this.waitForNext();
  }

  get summary() {
    if (this.phase !== PHASE.JUDGE) return '';
    if (!this.winners.length) return this.presses.size ? 'Kimse doğru anda basmadı.' : 'Kimse basmadı.';
    return `En hızlı: ${this.winners.map(({ name }) => name).join(', ')}, ${this.presses.get(this.winners[0].id).ms} milisaniye.`;
  }

  /** Telefona hangi işaretin geldiği ya da doğru olup olmadığı söylenmez; yalnızca işaretin sıra numarası gider. */
  phoneView(player) {
    if (this.phase !== PHASE.WINDOW) return null;
    const press = this.presses.get(player.id);
    return { type: BUZZ_STATE, signal: this.current, state: !press ? 'open' : press.isEarly ? 'early' : press.isFoul ? 'foul' : 'pressed' };
  }

  phoneInfo(player) {
    switch (this.phase) {
      case PHASE.SETUP: return { title: 'Senkron Buzzer', text: 'Ana ekrandaki kurala uyan işaret çıkınca telefonuna ilk sen bas.' };
      case PHASE.RULE_CUE: return { title: this.ruleText, text: 'Gözün ana ekranda olsun.' };
      case PHASE.JUDGE: return this.#resultInfo(player);
      case PHASE.GAME_OVER: return this.#finalInfo(player);
      default: return { title: 'Ana ekrana bak' };
    }
  }

  takeInput(playerId, control, content) {
    if (control !== BUZZ_CONTROL || this.phase !== PHASE.WINDOW || this.presses.has(playerId)) return false;
    const [seen, phoneMs] = content.split(':').map((part) => (part === undefined || part === '' ? NaN : Number(part)));
    if (!Number.isInteger(seen)) return false;
    const hostMs = Date.now() - this.#shownAt;
    // Telefon henüz önceki işareti gösteriyorsa kendi ölçümü ona aittir, kullanılmaz.
    const ms = seen === this.current ? fairTime(phoneMs, hostMs) : hostMs;
    const isEarly = this.current < 0 || (this.isLive && ms < HUMAN_MS);
    const isFoul = isEarly || !this.isLive;
    this.presses.set(playerId, { isFoul, isEarly, ms, phoneMs: Number.isFinite(phoneMs) ? phoneMs : null, hostMs });
    if (isFoul) this.buzz([300], [playerId]);
    return true;
  }

  get #correct() { return [...this.presses].filter(([, press]) => !press.isFoul); }
  get #isEveryoneOut() { return this.connected.length > 0 && this.connected.every(({ id }) => this.presses.has(id)); }

  #gainOf(playerId) {
    if (this.presses.get(playerId).isFoul) return this.settings.penalty === 'point' ? -1 : 0;
    return this.winners.some(({ id }) => id === playerId) ? 1 : 0;
  }

  #resultInfo(player) {
    const press = this.presses.get(player.id);
    if (!press) return { title: 'Basmadın', text: this.summary };
    if (press.isFoul) return { title: press.isEarly ? 'Erken bastın' : 'Tuzağa bastın', text: this.settings.penalty === 'point' ? '1 puan kaybettin.' : 'Bu turu kaybettin.' };
    if (this.winners.includes(player)) return { title: 'En hızlı sensin, +1', text: `${press.ms} milisaniye` };
    const place = 1 + this.#correct.filter(([, other]) => other.ms < press.ms).length;
    return { title: `${place}. sırada bastın`, text: `${press.ms} milisaniye` };
  }

  #finalInfo(player) {
    const { rank } = this.ranking.find((entry) => entry.player === player);
    return { title: rank === 1 ? 'Kazandın' : `${rank}. oldun`, text: `Toplam ${player.score} puan` };
  }
}

const between = ([min, max]) => min + Math.random() * (max - min);
