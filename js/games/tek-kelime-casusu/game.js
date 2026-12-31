/** Tek Kelime Casusu kuralları: çoğunluğa bir kelime, casusa yakını; sırayla ipucu, sonra oylama. */
import { POOL } from '../shared/deck-tr.js';
import { TONE } from '../shared/narrator.js';
import { PartyGame } from '../shared/party-game.js';
import { playerOptions, shuffle } from '../shared/voting-engine.js';
import manifest from './manifest.js';

export const PHASE = Object.freeze({
  SETUP: 'SETUP',
  WORD_DEAL: 'WORD_DEAL',
  TURN_CLUES: 'TURN_CLUES',
  VOTE: 'VOTE',
  REVEAL: 'REVEAL',
  GAME_OVER: 'GAME_OVER',
});

export const CLUE_MODE = Object.freeze({ WRITE: 'write', SPEAK: 'speak' });

const MAX_CLUE = 24;
const CREW_POINTS = 1;
const SPY_POINTS = 2; // Casus tek başına oynar ve sırası seyrek gelir

export class SpyGame extends PartyGame {
  words = null;      // { common, spy }
  cast = new Map();  // Bu turda oynayanlar, ipucu sırasıyla: id -> { isSpy, clues }. clues: metin, '' sesli söylendi, null pas
  lap = 0;
  activeId = null;   // İpucu sırası gelen
  isCaught = false;
  gains = new Map();
  #deck;
  #unread = '';      // Yazılmış ama henüz sesli okunmamış ipucu; sıradaki anonsun başına eklenir

  constructor({ deck, ...options }) {
    super({ ...options, minPlayers: manifest.minPlayers, phases: { setup: PHASE.SETUP, over: PHASE.GAME_OVER } });
    this.#deck = deck;
    this.refresh();
  }

  get question() { return 'Casus kim?'; }
  get canRedraw() { return false; }
  get closeLabel() { return this.phase === PHASE.TURN_CLUES ? 'Sırayı geç' : super.closeLabel; }
  get spies() { return [...this.cast.keys()].filter((id) => this.cast.get(id).isSpy).map((id) => this.players.get(id)); }

  /** Kelime almayan bu turun dışındadır. */
  mayVote(playerId) { return this.cast.has(playerId); }

  async playRound() {
    this.#deal();
    this.enter(PHASE.WORD_DEAL);
    this.buzz([120, 60, 120]);
    await this.announce('Kelimeler dağıtıldı. Herkes telefonundan kendi kelimesine baksın.', TONE.START);
    await this.waitForNext({ label: 'İpuçlarına geç', phoneLabel: 'Kelimemi gördüm', isMidRound: true, from: [...this.cast.keys()] });

    this.phase = PHASE.TURN_CLUES;
    for (this.lap = 1; this.lap <= this.settings.laps; this.lap += 1) {
      for (const [playerId, { clues }] of this.cast) clues.push(await this.#takeClue(playerId));
    }
    this.activeId = null;

    this.enter(PHASE.VOTE);
    await this.announce(`${this.#readUnread()}İpuçları bitti. Casus kim?`, TONE.ALERT);
    const { winnerId } = await this.castVotes({
      options: playerOptions([...this.cast.keys()].map((id) => this.players.get(id))),
      allowSelfVote: false,
      anonymous: this.settings.anonymous,
      tieRule: this.settings.tieRule,
    });
    this.isCaught = Boolean(this.cast.get(winnerId)?.isSpy);
    this.gains = this.#score();
    this.enter(PHASE.REVEAL);
    await this.announce(this.summary, this.isCaught ? TONE.SUCCESS : TONE.FAIL);
    this.addPoints(this.gains);
    this.refresh();
    this.buzz([120, 60, 120], [...this.gains.keys()]);
    await this.waitForNext();
  }

  /** Sonucun kısa özeti; sesli de okunur. */
  get summary() {
    if (!this.vote?.result) return '';
    const names = this.spies.map((spy) => spy.name).join(', ');
    const isPlural = this.spies.length > 1;
    if (this.isCaught) return isPlural ? `Casus yakalandı. Casuslar: ${names}.` : `Casus yakalandı: ${names}.`;
    const suspect = this.players.get(this.vote.result.winnerId);
    const missed = suspect ? `${suspect.name} masumdu. ` : 'Kimse seçilmedi. ';
    return missed + (isPlural ? `Casuslar kaçtı: ${names}.` : `Casus kaçtı: ${names}.`);
  }

  phoneInfo(player) {
    if (this.phase === PHASE.SETUP) return { title: 'Tek Kelime Casusu', text: 'Sana gizli bir kelime gelecek. Casusun kelimesi herkesinkinden biraz farklı.' };
    if (this.phase === PHASE.GAME_OVER) return this.#finalInfo(player);
    if (!this.cast.has(player.id)) return { title: 'Bu turu izliyorsun', text: 'Kelimeler dağıtılırken burada değildin.' };
    if (this.phase === PHASE.WORD_DEAL) return { title: 'Kelimeni öğren', text: 'Kimseye söyleme. Seninki casusun kelimesi olabilir.' };
    if (this.phase === PHASE.VOTE) return { title: 'Casus kim?', text: 'Birazdan oy vereceksin.' };
    if (this.phase === PHASE.REVEAL) return this.#resultInfo(player);
    if (this.activeId === player.id) return { title: 'Sıra sende', text: 'Kelimeni anlatan tek bir kelime söyle.' };
    return { title: `Sıra: ${this.players.get(this.activeId)?.name ?? ''}`, text: 'İpucunu dinle, seninkiyle uyuşuyor mu?' };
  }

  phoneSecret(player) {
    const role = this.cast.get(player.id);
    if (!role || ![PHASE.WORD_DEAL, PHASE.TURN_CLUES].includes(this.phase)) return null;
    return {
      label: role.isSpy && this.settings.spyKnows ? 'Casus sensin. Sana gelen kelime' : 'Kelimen',
      text: this.#wordOf(player.id),
      isHeld: this.settings.holdToShow,
    };
  }

  #deal() {
    this.vote = null;
    this.lap = 0;
    this.#unread = '';
    this.activeId = null;
    this.isCaught = false;
    this.gains = new Map();
    const { a, b } = this.#deck.draw(POOL.WORDS);
    const [common, spy] = shuffle([a, b]);
    this.words = { common, spy };
    const ids = this.connected.map((player) => player.id);
    const spyCount = Math.max(1, Math.min(this.settings.spies, Math.floor((ids.length - 1) / 2)));
    const spyIds = new Set(shuffle(ids).slice(0, spyCount));
    this.cast = new Map(shuffle(ids).map((id) => [id, { isSpy: spyIds.has(id), clues: [] }]));
  }

  async #takeClue(playerId) {
    const player = this.players.get(playerId);
    if (!player.connected) return null;
    this.activeId = playerId;
    this.buzz([120, 60, 120], [playerId]);
    this.narrator.say(`${this.#readUnread()}Sıra: ${player.name}.`, { tone: TONE.TURN }); // Beklenmez; ipucu o sırada da yazılabilir
    const seconds = this.settings.clueSeconds;
    if (this.settings.clueMode === CLUE_MODE.SPEAK) {
      const done = await this.waitForNext({ label: 'Sıradaki', phoneLabel: 'Söyledim', isMidRound: true, from: [playerId], seconds });
      return done.has(playerId) ? '' : null;
    }
    const texts = await this.collectTexts({
      question: 'Tek kelimelik ipucu ver',
      hint: 'Kelimeni ele verme, ama bildiğini de belli et.',
      placeholder: 'Bir kelime',
      maxLength: MAX_CLUE,
      seconds,
      writers: [playerId],
      settle: 300,
      refuse: (text) => this.#refuseClue(text, playerId),
    });
    const clue = texts.get(playerId) ?? null;
    this.#unread = clue ?? '';
    return clue;
  }

  #readUnread() {
    const text = this.#unread && `${this.#unread}. `;
    this.#unread = '';
    return text;
  }

  /** Nedeni yalnızca yazan görür. Başkasının kelimesi yazılırsa uyarılmaz; uyarı o kelimeyi ele verirdi. */
  #refuseClue(text, playerId) {
    if (/\s/.test(text)) return 'Tek kelime yazmalısın.';
    const clue = lower(text);
    if (clue.startsWith(lower(this.#wordOf(playerId)))) return 'Kendi kelimeni yazamazsın.';
    const said = [...this.cast.values()].flatMap((role) => role.clues).filter(Boolean);
    return said.some((other) => lower(other) === clue) ? 'Bu ipucu verildi, başka bir kelime bul.' : null;
  }

  #wordOf(playerId) { return this.cast.get(playerId).isSpy ? this.words.spy : this.words.common; }

  #score() {
    const winners = [...this.cast].filter(([, role]) => role.isSpy !== this.isCaught);
    return new Map(winners.map(([id]) => [id, this.isCaught ? CREW_POINTS : SPY_POINTS]));
  }

  #resultInfo(player) {
    const gain = this.gains.get(player.id);
    const { isSpy } = this.cast.get(player.id);
    const points = gain ? `, +${gain}` : '';
    const title = isSpy ? (this.isCaught ? 'Casus sendin, yakalandın' : `Casus sendin, kaçtın${points}`)
      : this.isCaught ? `Casusu buldunuz${points}` : 'Casus kaçtı';
    const names = this.spies.map((spy) => spy.name).join(', ');
    return { title, text: `Casus: ${names}. Kelimeler: ${this.words.common}, casusta ${this.words.spy}.` };
  }

  #finalInfo(player) {
    const { rank } = this.ranking.find((entry) => entry.player === player);
    return { title: rank === 1 ? 'Kazandın' : `${rank}. oldun`, text: `Toplam ${player.score} puan` };
  }
}

const lower = (text) => text.toLocaleLowerCase('tr');
