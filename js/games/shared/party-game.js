/**
 * Turlu parti oyunlarının ortak akışı: oyuncular, puan, süre, oylama, metin toplama ve kopup dönme.
 * Ekrana dokunmaz. Oyun bunu genişletip playRound() ve phoneInfo() yazar, ana ekranı onChange ile çizer.
 *
 * Telefonlara olay değil, her değişiklikte o oyuncunun görmesi gereken ekranın tamamı gönderilir.
 * Kopan telefon bu yüzden tek mesajla kaldığı yere döner.
 */
import { MSG } from '../../core/protocol.js';
import { haptic } from '../_shared/signals.js';
import { cleanText } from './deck-tr.js';
import { Narrator, TONE } from './narrator.js';
import { PARTY_INFO, READY_CONTROL, TEXT_CONTROL, TEXT_STATE } from './party-pad.js';
import { CAST, OUTCOME, VOTE_CONTROL, VotingRound } from './voting-engine.js';

const CANCELLED = Symbol('oyun sıfırlandı');
const SETTLE_MS = 1200; // Herkes oy verdikten sonra fikir değiştirme payı

export class PartyGame {
  phase;
  round = 0;
  vote = null;           // Süren ya da sonucu gösterilen VotingRound
  #writing = null;       // Süren metin toplama: { texts, errors, writers, rules }
  settings;
  narrator;
  players = new Map();   // id -> { id, name, color, connected, score, badges }

  #api;
  #setupPhase;
  #overPhase;
  #minPlayers;
  #onChange;
  #onTime;
  #gate = null;          // Akışın beklediği yer
  #endsAt = null;
  #timedOut = false;
  #step = 0;             // Her oylama ve bekleme ayrı numara alır; geç kalan eski girdiler böyle ayıklanır
  #ready = new Set();
  #stop = null;          // Süren bekleme: { label, phoneLabel, isMidRound, from }
  #abandoned = false;
  #sent = new Map();     // id -> son gönderilen { view, hud }
  #lastTick = null;
  #clock;

  /**
   * @param {object} options
   * @param {object} options.api        Çekirdeğin init() ile verdiği nesne
   * @param {object} options.settings   En az { rounds, seconds, voice, tones, haptic }
   * @param {number} options.minPlayers
   * @param {{ setup: string, over: string }} options.phases
   * @param {() => void} [options.onChange]                      Ana ekran yeniden çizilmeli
   * @param {(secondsLeft: number|null) => void} [options.onTime]
   */
  constructor({ api, settings, minPlayers, phases, narrator = new Narrator(), onChange = () => {}, onTime = () => {} }) {
    this.#api = api;
    this.settings = settings;
    this.#minPlayers = minPlayers;
    this.#setupPhase = phases.setup;
    this.#overPhase = phases.over;
    this.phase = phases.setup;
    this.narrator = narrator;
    this.#onChange = onChange;
    this.#onTime = onTime;
    this.#applySound();
    for (const player of api.players) this.#admit(player);
    this.#clock = setInterval(() => this.#tick(), 200);
  }

  // --- Oyunun yazdığı kısım -----------------------------------------------------------------

  /** Tek tur. Oylama castVotes(), bekleme waitForNext() ile yapılır. */
  async playRound() { throw new Error('playRound() yazılmalı.'); }

  /** Oylama dışındayken oyuncunun telefonunda yazan. @returns {{ title: string, text?: string }} */
  phoneInfo() { return { title: 'Ana ekrana bak' }; }

  /** Telefonda basılı tutunca (ya da doğrudan) görünen gizli bilgi. @returns {{ label: string, text: string, isHeld: boolean }|null} */
  phoneSecret() { return null; }

  /** Oylama ekranında yalnızca bu oyuncunun göreceği not. */
  phoneNote() { return null; }

  /** Oyuna özel telefon ekranı: { type, ... }. null ise ortak ekranlardan uygun olanı çizilir. */
  phoneView() { return null; }

  /** Telefonun üst çubuğunda, puanın yanında yazan (herkese açık) not. */
  phoneMessage() { return null; }

  /** Oyuna özel ekranın gönderdiği girdi. Eski ekrandan geç gelenler buraya ulaşmaz. @returns {boolean} Kabul edildiyse true */
  takeInput() { return false; }

  /** Bu oyuncu süren turda oy verebilir mi? */
  mayVote() { return true; }

  /** Tur başlayabilir mi? */
  get canStart() { return this.connected.length >= this.#minPlayers; }

  /** Süren oylamada ya da yazmada soru değiştirilebilir mi? */
  get canRedraw() { return true; }

  get redrawLabel() { return 'Başka soru'; }

  /** Süren oylamayı ya da yazmayı erken bitiren düğme */
  get closeLabel() { return this.#writing ? 'Yazmayı bitir' : 'Oylamayı bitir'; }

  /** Turu telefonlar da geçebilir mi? */
  get phonesCanAdvance() { return true; }

  // --- Durum ----------------------------------------------------------------------------------

  get connected() { return [...this.players.values()].filter((player) => player.connected); }
  get missingPlayers() { return Math.max(0, this.#minPlayers - this.connected.length); }
  get isSetup() { return this.phase === this.#setupPhase; }
  get isOver() { return this.phase === this.#overPhase; }
  get isLastRound() { return this.round >= this.settings.rounds; }
  get roundLabel() { return `Tur ${this.round}/${this.settings.rounds}`; }
  get isWriting() { return this.#writing !== null; }
  get isWaitingForNext() { return this.#stop !== null; }
  get nextLabel() { return this.#stop?.label ?? ''; }
  get canAdvance() { return Boolean(this.#stop?.isMidRound) || this.isLastRound || this.canStart; }
  /** Beklenen durak oyunun son durağı mı? */
  get isFinalStop() { return this.isWaitingForNext && !this.#stop.isMidRound && this.isLastRound; }

  /** Telefonlardan oy ya da metin beklenirken kaç kişinin bitirdiği; countLabel ve doneLabel ana ekranda yazar. */
  get progress() {
    if (this.vote?.isOpen) {
      return {
        done: this.vote.votedCount, total: this.vote.voterCount, has: (id) => this.vote.choiceOf(id) !== null,
        countLabel: 'oy verildi', doneLabel: 'Oy verdi',
      };
    }
    if (!this.#writing) return null;
    const { texts, writers } = this.#writing;
    return { done: texts.size, total: writers.size, has: (id) => texts.has(id), countLabel: 'kişi yazdı', doneLabel: 'Yazdı' };
  }

  get readyIds() { return this.#ready; }
  /** Süren geri sayımın bitiş anı (ms); her yeni sayımda değişir. */
  get endsAt() { return this.#endsAt; }
  /** Son bekleme, süresi dolduğu için mi bitti? */
  get timedOut() { return this.#timedOut; }
  get secondsLeft() {
    return this.#endsAt === null ? null : Math.max(0, Math.ceil((this.#endsAt - Date.now()) / 1000));
  }

  /** Puana göre sıralı liste; eşit puanlar aynı sırayı paylaşır. */
  get ranking() {
    const sorted = [...this.players.values()].sort((a, b) => b.score - a.score);
    return sorted.map((player) => ({ player, rank: 1 + sorted.findIndex((other) => other.score === player.score) }));
  }

  // --- Ana ekranın düğmeleri ----------------------------------------------------------------------

  start() {
    if (!this.canStart || !(this.isSetup || this.isOver)) return;
    this.#clearScores();
    this.#play();
  }

  /** Beklenen anonsu, oylamayı ya da sonuç ekranını bitirir. */
  skip() {
    this.narrator.stop();
    this.#gate?.finish();
  }

  next() {
    if (this.#stop && this.canAdvance) this.skip();
  }

  /** Süren oylamayı ya da yazmayı sonuçsuz bırakır; castVotes() ve collectTexts() null döner. */
  redraw() {
    if (!this.progress || !this.canRedraw) return;
    this.#abandoned = true;
    this.skip();
  }

  /** Kalan turları oynamadan sıralamaya geçer. */
  finish() {
    this.#cancel();
    this.#showRanking();
  }

  backToSetup() {
    this.#cancel();
    this.#clearScores();
    this.enter(this.#setupPhase);
  }

  changeSetting(key, value) {
    this.settings[key] = value;
    this.#applySound();
    this.refresh();
  }

  destroy() {
    this.#cancel();
    clearInterval(this.#clock);
    this.narrator.destroy();
  }

  // --- Çekirdeğin kancaları -------------------------------------------------------------------------

  join(player) {
    this.#admit(player);
    this.#sent.delete(player.id); // Dönen telefonun ekranı sıfırdan başlar
    if (this.mayVote(player.id)) this.vote?.join(player.id);
    if (this.#writing?.rules.writers === null) this.#writing.writers.add(player.id);
    this.refresh();
    this.#gate?.poke();
  }

  leave(playerId) {
    const player = this.players.get(playerId);
    if (!player) return;
    if (this.isSetup) this.players.delete(playerId);
    else player.connected = false;
    this.vote?.leave(playerId);
    this.refresh();
    this.#gate?.poke();
  }

  input(playerId, control, value) {
    if (typeof value !== 'string' || !this.players.has(playerId)) return;
    const split = value.indexOf(':');
    if (value.slice(0, split) !== String(this.#step)) return;
    const content = value.slice(split + 1);
    if (control === VOTE_CONTROL) {
      if (this.vote?.cast(playerId, content) !== CAST.OK) return;
    } else if (control === TEXT_CONTROL) {
      if (!this.#acceptText(playerId, content)) return;
    } else if (control === READY_CONTROL && this.#isAwaited(playerId)) {
      this.#ready.add(playerId);
    } else if (!this.takeInput(playerId, control, content)) {
      return;
    }
    this.refresh();
    this.#gate?.poke();
  }

  // --- Akışın yapı taşları -----------------------------------------------------------------------------

  enter(phase) {
    this.phase = phase;
    this.refresh();
  }

  /**
   * Süre dolana, isDone sağlanana ya da skip() çağrılana kadar bekler. Oyuna özel ekranlar bunun üstüne kurulur.
   * @param {object} [options]
   * @param {number|null} [options.seconds]
   * @param {number|null} [options.until]         seconds yerine kesin bitiş anı (ms); birkaç beklemeye yayılan süreler için
   * @param {boolean} [options.isHidden]          Kalan süre ne ana ekranda ne telefonda görünür
   * @param {(() => boolean)|null} [options.isDone]
   * @param {number} [options.settle]             isDone sağlandıktan sonra beklenecek pay (ms)
   * @param {boolean} [options.isContinued]       Önceki beklemenin devamıdır; yoldaki girdiler geçerli kalır
   */
  async pause({ isContinued = false, ...options } = {}) {
    if (!isContinued) this.#step += 1;
    await this.#hold(options);
  }

  /** Oyunun kendi değiştirdiği bir durumdan sonra beklemenin bitip bitmediğine yeniden bakılır. */
  poke() { this.#gate?.poke(); }

  /** Tek bir telefona oyuna özel bir ileti yollar. Kalıcı bilgi buradan değil phoneView() ile gider. */
  send(playerId, message) {
    if (this.players.get(playerId)?.connected) this.#api.sendToPlayer(playerId, message);
  }

  async announce(text, tone) {
    const finished = this.#hold();
    const gate = this.#gate;
    this.narrator.say(text, { tone }).then(() => gate.finish());
    await finished;
  }

  /**
   * Oylamayı açar, süre dolunca ya da herkes oy verince kapatır; gerekirse yeniden oylar.
   * @param {object} rules  VotingRound ayarları (options ve eşitlik kuralı gibi)
   * @returns {Promise<object|null>}  Sonuç; redraw() çağrıldıysa null
   */
  async castVotes(rules) {
    const voters = this.connected.map((player) => player.id).filter((id) => this.mayVote(id));
    this.vote = new VotingRound({ ...rules, voters });
    for (;;) {
      this.#step += 1;
      this.buzz([50]);
      await this.#hold({ seconds: this.settings.seconds, isDone: () => this.vote.isComplete, settle: SETTLE_MS });
      if (this.#wasAbandoned()) {
        this.vote = null;
        return null;
      }
      const result = this.vote.close();
      this.#step += 1;
      if (result.outcome !== OUTCOME.REVOTE) return result;
      this.refresh();
      await this.announce('Oylar eşit çıktı. Eşit kalanlar için yeniden oy verin.', TONE.ALERT);
      this.vote.startRevote();
    }
  }

  /**
   * Telefonlardan metin toplar; süre dolunca ya da beklenen herkes gönderince biter. O ana kadar metin değiştirilebilir.
   * @param {object} rules
   * @param {string} rules.question        Telefondaki başlık
   * @param {string} [rules.hint]
   * @param {string} [rules.placeholder]
   * @param {number} rules.maxLength       En fazla 150; çekirdek 200 karakterden uzun girdiyi atar
   * @param {number} rules.seconds
   * @param {string[]|null} [rules.writers]  null ise herkes, sonradan gelenler de
   * @param {number} [rules.settle]        Herkes gönderdikten sonra fikir değiştirme payı (ms)
   * @param {(text: string, playerId: string) => string|null} [rules.refuse]  Metni geri çevirme nedeni; yalnızca yazana gider
   * @returns {Promise<Map<string, string>|null>}  oyuncu -> metin; redraw() çağrıldıysa null
   */
  async collectTexts({ hint = '', placeholder = '', writers = null, settle = SETTLE_MS, refuse = () => null, ...rest }) {
    const rules = { hint, placeholder, writers, refuse, ...rest };
    const writing = {
      rules,
      texts: new Map(),
      errors: new Map(),
      writers: new Set(writers ?? this.connected.map((player) => player.id)),
    };
    this.vote = null;
    this.#writing = writing;
    this.#step += 1;
    const isDone = () => {
      const awaited = this.connected.filter((player) => writing.writers.has(player.id));
      return awaited.length > 0 && awaited.every((player) => writing.texts.has(player.id));
    };
    await this.#hold({ seconds: rules.seconds, isDone, settle });
    this.#writing = null;
    this.#step += 1;
    return this.#wasAbandoned() ? null : writing.texts;
  }

  /**
   * Ana ekrandaki düğmeye basılana ya da beklenen herkes telefonundan onaylayana kadar bekler.
   * @param {object} [options]
   * @param {string} [options.label]          Ana ekrandaki düğme
   * @param {string} [options.phoneLabel]     Telefondaki düğme
   * @param {boolean} [options.isMidRound]    Tur içindeki durak; oyuncu sayısı azalsa da geçilir
   * @param {string[]|null} [options.from]    Yalnızca bu oyuncular onaylar; null ise herkes
   * @param {number|null} [options.seconds]
   * @param {number|null} [options.until]     seconds yerine kesin bitiş anı (ms)
   * @param {boolean} [options.isHidden]      Kalan süre görünmez
   * @param {number} [options.settle]
   * @returns {Promise<Set<string>>}  Onaylayanlar
   */
  async waitForNext({
    label = this.isLastRound ? 'Sıralamayı göster' : 'Sonraki tur', phoneLabel = label, isMidRound = false, from = null,
    seconds = null, until = null, isHidden = false, settle = 300,
  } = {}) {
    this.#ready.clear();
    this.#step += 1;
    this.#stop = { label, phoneLabel, isMidRound, from };
    const isDone = () => {
      const awaited = this.connected.filter((player) => this.#isAwaited(player.id));
      return awaited.length > 0 && awaited.every((player) => this.#ready.has(player.id));
    };
    await this.#hold({ seconds, until, isHidden, isDone, settle });
    this.#stop = null;
    return new Set(this.#ready);
  }

  /** @param {Map<string, number>} points  oyuncu -> eklenecek puan (eksi olabilir) */
  addPoints(points) {
    for (const [playerId, amount] of points) {
      const player = this.players.get(playerId);
      if (player) player.score += amount;
    }
  }

  /** @param {string[]|null} playerIds  null ise herkes */
  buzz(pattern, playerIds = null) {
    if (!this.settings.haptic) return;
    for (const { id } of this.connected) {
      if (!playerIds || playerIds.includes(id)) this.#api.sendToPlayer(id, haptic(pattern));
    }
  }

  /** Ana ekranı çizdirir, yalnızca değişen telefonlara yeni görünüm yollar. */
  refresh() {
    this.#onChange();
    for (const player of this.connected) {
      const sent = this.#sent.get(player.id) ?? {};
      const view = this.#viewFor(player);
      const viewKey = JSON.stringify([view, this.#endsAt]);
      const hud = {
        score: this.isSetup ? null : player.score,
        status: this.isSetup || this.isOver ? null : this.roundLabel,
        message: this.phoneMessage(player),
      };
      const hudKey = JSON.stringify(hud);
      if (sent.hud !== hudKey) this.#api.sendToPlayer(player.id, { type: MSG.PLAYER_HUD, ...hud });
      if (sent.view !== viewKey) this.#api.sendToPlayer(player.id, { ...view, secondsLeft: this.secondsLeft });
      this.#sent.set(player.id, { view: viewKey, hud: hudKey });
    }
  }

  // --- İç işleyiş -----------------------------------------------------------------------------------------

  /** Süren durakta bu telefonun onayı bekleniyor mu? */
  #isAwaited(playerId) {
    if (!this.#stop) return false;
    const { isMidRound, from } = this.#stop;
    if (!isMidRound && !this.isLastRound && !(this.canStart && this.phonesCanAdvance)) return false;
    return !from || from.includes(playerId);
  }

  #acceptText(playerId, value) {
    if (!this.#writing?.writers.has(playerId)) return false;
    const { texts, errors, rules } = this.#writing;
    const text = [...cleanText(value)].slice(0, rules.maxLength).join('').trim();
    if (!text) return false;
    const error = rules.refuse(text, playerId);
    if (error) {
      errors.set(playerId, error);
    } else {
      errors.delete(playerId);
      texts.set(playerId, text);
    }
    return true;
  }

  #wasAbandoned() {
    const was = this.#abandoned;
    this.#abandoned = false;
    return was;
  }

  async #play() {
    try {
      while (!this.isLastRound) {
        this.round += 1;
        await this.playRound();
      }
      this.#showRanking();
    } catch (reason) {
      if (reason !== CANCELLED) throw reason;
    }
  }

  #showRanking() {
    this.vote = null;
    this.enter(this.#overPhase);
    this.narrator.signal(TONE.END);
    this.buzz([200, 80, 200]);
  }

  #viewFor(player) {
    const step = this.#step;
    const own = this.phoneView(player);
    if (own) return { ...own, step };
    if (this.vote?.isOpen) {
      return { ...this.vote.playerMessage(player.id), step, question: this.question, note: this.phoneNote(player) };
    }
    const secret = this.phoneSecret(player);
    if (this.#writing?.writers.has(player.id)) {
      const { texts, errors, writers, rules: { question, hint, placeholder, maxLength } } = this.#writing;
      return {
        type: TEXT_STATE, step, question, hint, placeholder, maxLength, secret,
        text: texts.get(player.id) ?? null,
        error: errors.get(player.id) ?? null,
        doneCount: texts.size,
        writerCount: writers.size,
      };
    }
    const isTie = this.vote?.result?.outcome === OUTCOME.REVOTE;
    const info = isTie ? { title: 'Oylar eşit', text: 'Eşit kalanlar için yeniden oy verilecek.' } : this.phoneInfo(player);
    const isReady = this.#ready.has(player.id);
    const button = this.#isAwaited(player.id) ? { label: isReady ? 'Diğerleri bekleniyor' : this.#stop.phoneLabel, isReady } : null;
    return { type: PARTY_INFO, step, text: '', ...info, secret, button };
  }

  #admit({ id, name, color }) {
    const known = this.players.get(id) ?? { id, score: 0, badges: [] };
    this.players.set(id, Object.assign(known, { name, color, connected: true }));
  }

  #clearScores() {
    this.round = 0;
    this.vote = null;
    for (const player of this.players.values()) {
      if (player.connected) Object.assign(player, { score: 0, badges: [] });
      else this.players.delete(player.id);
    }
  }

  #applySound() {
    this.narrator.voiceEnabled = this.settings.voice;
    this.narrator.toneEnabled = this.settings.tones;
  }

  #cancel() {
    this.#stop = null;
    this.#writing = null;
    this.#abandoned = false;
    this.#gate?.cancel();
    this.narrator.stop();
  }

  /**
   * pause() ile aynı kurallarla bekler; oyun sıfırlanırsa reddedilir.
   * isDone sağlanınca settle kadar daha beklenir ki yanlış dokunan fikrini değiştirebilsin.
   */
  #hold({ seconds = null, until = seconds === null ? null : Date.now() + seconds * 1000, isHidden = false, isDone = null, settle = 0 } = {}) {
    return new Promise((resolve, reject) => {
      let deadline = null;
      let settling = null;
      const close = (after, timedOut = false) => {
        if (this.#gate !== gate) return;
        this.#timedOut = timedOut;
        clearTimeout(deadline);
        clearTimeout(settling);
        this.#gate = null;
        this.#endsAt = null;
        after();
      };
      const gate = {
        finish: () => close(resolve),
        cancel: () => close(() => reject(CANCELLED)),
        poke: () => {
          clearTimeout(settling);
          if (isDone?.()) settling = setTimeout(gate.finish, settle);
        },
      };
      this.#gate = gate;
      if (until !== null) {
        if (!isHidden) this.#endsAt = until;
        deadline = setTimeout(() => close(resolve, true), Math.max(0, until - Date.now()));
      }
      this.refresh();
      gate.poke();
    });
  }

  #tick() {
    const { secondsLeft } = this;
    this.#onTime(secondsLeft);
    if (secondsLeft === this.#lastTick) return;
    this.#lastTick = secondsLeft;
    if (secondsLeft > 0 && secondsLeft <= 5) this.narrator.signal(TONE.TICK);
  }
}
