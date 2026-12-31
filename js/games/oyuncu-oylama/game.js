/** Oyuncu Oylama kuralları: soru ya da ödül gelir, herkes bir oyuncu seçer, etkisi ona yazılır. */
import { POOL } from '../shared/deck-tr.js';
import { TONE } from '../shared/narrator.js';
import { PartyGame } from '../shared/party-game.js';
import { OUTCOME, TIE_RULE, playerOptions, shuffle } from '../shared/voting-engine.js';
import { CHESTS } from './chests.js';
import manifest from './manifest.js';

export const PHASE = Object.freeze({
  MODE_SELECT: 'MODE_SELECT',
  CAST_VOTE: 'CAST_VOTE',
  TALLY: 'TALLY',
  APPLY_EFFECT: 'APPLY_EFFECT',
  GAME_OVER: 'GAME_OVER',
});

export const MODE = Object.freeze({ MOST: 'most', GIVE: 'give', CHEST: 'chest', FREE: 'free' });

export const MAX_QUESTION = 120;

export class PlayerVoteGame extends PartyGame {
  mode = MODE.MOST;
  freeQuestion = ''; // Ana ekranda yazılan, henüz sorulmamış soru
  question = '';
  card = null;       // GIVE: { award }, CHEST: { item, points }
  target = null;     // Seçilen oyuncu
  gain = 0;          // Seçilene yazılan puan
  #deck;
  #chests = [];

  constructor({ deck, ...options }) {
    super({ ...options, minPlayers: manifest.minPlayers, phases: { setup: PHASE.MODE_SELECT, over: PHASE.GAME_OVER } });
    this.#deck = deck;
    this.refresh();
  }

  get canRedraw() { return this.mode !== MODE.FREE; }
  get canStart() { return super.canStart && (this.mode !== MODE.FREE || Boolean(this.freeQuestion.trim())); }
  get phonesCanAdvance() { return this.mode !== MODE.FREE; } // Soru ana ekranda yazılırken tur kaçmasın

  /** Tur sırasında değiştirilirse sonraki turdan başlayarak geçerli olur. */
  setMode(mode) {
    this.mode = mode;
    this.refresh();
  }

  setFreeQuestion(text) {
    this.freeQuestion = text.slice(0, MAX_QUESTION);
    this.refresh();
  }

  async playRound() {
    let result = null;
    while (!result) {
      this.vote = null;
      this.target = null;
      this.gain = 0;
      this.#ask();
      this.enter(PHASE.CAST_VOTE);
      await this.announce(this.question, TONE.START);
      // Herkes aynı anda koptuysa seçenek listesi boş kalmasın.
      const candidates = this.connected.length ? this.connected : [...this.players.values()];
      const { tieRule, anonymous, allowSelfVote } = this.settings;
      result = await this.castVotes({ options: playerOptions(candidates), tieRule, anonymous, allowSelfVote });
    }
    this.target = this.players.get(result.winnerId) ?? null;
    this.gain = this.target ? this.#pointsForTarget() : 0;
    this.enter(PHASE.TALLY);
    await this.announce(this.summary, TONE.REVEAL);
    this.#applyEffect();
    this.enter(PHASE.APPLY_EFFECT);
    await this.waitForNext();
  }

  get summary() {
    const result = this.vote?.result;
    if (!result) return '';
    if (result.outcome === OUTCOME.EMPTY) return 'Kimse oy vermedi.';
    if (!this.target) return 'Oylar eşit. Kimse seçilmedi.';
    if (result.decidedBy === TIE_RULE.RANDOM) return `Oylar eşitti, kura ${this.target.name} dedi.`;
    if (result.decidedBy === TIE_RULE.MINORITY) return `Zirve eşitti, en az oyu alan ${this.target.name} seçildi.`;
    return `Seçilen: ${this.target.name}.`;
  }

  phoneInfo(player) {
    switch (this.phase) {
      case PHASE.MODE_SELECT: return { title: 'Oyuncu Oylama', text: 'Soru ana ekranda çıkacak, sen telefonundan birini seçeceksin.' };
      case PHASE.CAST_VOTE: return { title: this.question };
      case PHASE.GAME_OVER: return this.#finalInfo(player);
      default: return this.#resultInfo(player);
    }
  }

  #resultInfo(player) {
    const choice = this.players.get(this.vote.choiceOf(player.id));
    const text = choice ? `Verdiğin oy: ${choice.name}` : 'Oy vermedin.';
    if (!this.target) return { title: this.summary, text };
    if (this.target !== player) return { title: this.summary, text };
    const effect = this.card?.award ?? this.card?.item;
    return { title: 'Seçilen sensin', text: [effect, this.gain && `${signed(this.gain)} puan`].filter(Boolean).join(', ') || text };
  }

  #finalInfo(player) {
    const { rank } = this.ranking.find((entry) => entry.player === player);
    return { title: rank === 1 ? 'Birincisin' : `${rank}. oldun`, text: [`Toplam ${player.score} puan`, ...player.badges].join(', ') };
  }

  #ask() {
    this.card = null;
    if (this.mode === MODE.MOST) {
      this.question = this.#deck.draw(POOL.MOST);
    } else if (this.mode === MODE.GIVE) {
      this.card = { award: this.#deck.draw(POOL.GIVE) };
      this.question = `${this.card.award} kime verilsin?`;
    } else if (this.mode === MODE.CHEST) {
      if (!this.#chests.length) this.#chests = shuffle(CHESTS);
      this.card = this.#chests.pop();
      this.question = `${this.card.item}, ${signed(this.card.points)} puan. Kim alsın?`;
    } else {
      this.question = this.freeQuestion.replace(/\s+/g, ' ').trim();
      this.freeQuestion = '';
    }
  }

  #pointsForTarget() {
    return this.card?.points ?? (this.settings.awardPoints ? 1 : 0);
  }

  #applyEffect() {
    if (!this.target) return;
    this.addPoints(new Map([[this.target.id, this.gain]]));
    if (this.card?.award) this.target.badges.push(this.card.award);
    this.buzz(this.gain < 0 ? [300] : [120, 60, 120], [this.target.id]);
  }
}

export function signed(points) {
  return points > 0 ? `+${points}` : String(points);
}
