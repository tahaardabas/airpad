/** Azınlık Kazanır kuralları: iki zıt seçenek, gizli oy, az kalan tarafa puan. */
import { POOL } from '../shared/deck-tr.js';
import { TONE } from '../shared/narrator.js';
import { PartyGame } from '../shared/party-game.js';
import { OUTCOME, WIN_BY } from '../shared/voting-engine.js';
import manifest from './manifest.js';

export const PHASE = Object.freeze({
  SETUP: 'SETUP',
  PROMPT: 'PROMPT',
  SECRET_VOTE: 'SECRET_VOTE',
  TALLY: 'TALLY',
  SCORE: 'SCORE',
  GAME_OVER: 'GAME_OVER',
});

/** Tarafların rengi ana ekranda ve telefonda aynıdır. */
export const SIDE_COLOR = Object.freeze({ a: '#ffd166', b: '#a693ff' });

export class MinorityGame extends PartyGame {
  card = null;       // { a, b }
  gains = new Map(); // Bu turda puanı değişenler: oyuncu -> puan
  #deck;

  constructor({ deck, ...options }) {
    super({ ...options, minPlayers: manifest.minPlayers, phases: { setup: PHASE.SETUP, over: PHASE.GAME_OVER } });
    this.#deck = deck;
    this.refresh();
  }

  get question() { return 'Hangisi?'; }

  async playRound() {
    let result = null;
    while (!result) {
      this.vote = null;
      this.gains = new Map();
      this.card = this.#deck.draw(POOL.DILEMMAS);
      this.enter(PHASE.PROMPT);
      await this.announce(`${this.card.a}, yoksa ${this.card.b}?`, TONE.START);
      this.phase = PHASE.SECRET_VOTE;
      result = await this.castVotes({
        options: ['a', 'b'].map((id) => ({ id, label: this.card[id], color: SIDE_COLOR[id] })),
        winBy: WIN_BY.MINORITY,
        anonymous: this.settings.anonymous,
      });
    }
    this.gains = this.#score(result);
    this.enter(PHASE.TALLY);
    await this.announce(this.summary, TONE.REVEAL);
    this.addPoints(this.gains);
    this.enter(PHASE.SCORE);
    const winners = [...this.gains.keys()].filter((id) => this.gains.get(id) > 0);
    if (winners.length) this.buzz([120, 60, 120], winners);
    await this.waitForNext();
  }

  /** Sonucun tek cümlelik özeti; sesli de okunur. */
  get summary() {
    const result = this.vote?.result;
    if (!result) return '';
    switch (result.outcome) {
      case OUTCOME.WINNER: return `Azınlık kazandı: ${this.card[result.winnerId]}.`;
      case OUTCOME.UNANIMOUS: return this.gains.size ? 'Herkes aynı tarafı seçti. Hepiniz 1 puan kaybettiniz.' : 'Herkes aynı tarafı seçti. Kimse puan almadı.';
      case OUTCOME.TIE: return 'Tam ortadan ikiye bölündünüz. Kimse puan almadı.';
      default: return 'Kimse oy vermedi.';
    }
  }

  phoneInfo(player) {
    switch (this.phase) {
      case PHASE.SETUP: return { title: 'Azınlık Kazanır', text: 'İki seçenekten birini gizlice seçeceksin. Az kişinin seçtiği taraf puan alır.' };
      case PHASE.PROMPT: return { title: 'Ana ekrana bak', text: 'Yeni ikilem geliyor.' };
      case PHASE.GAME_OVER: return this.#finalInfo(player);
      default: return this.#resultInfo(player);
    }
  }

  #resultInfo(player) {
    const { outcome, winnerId } = this.vote.result;
    const choice = this.vote.choiceOf(player.id);
    const gain = this.gains.get(player.id) ?? 0;
    if (choice === null) return { title: 'Oy vermedin', text: this.summary };
    const text = `Seçimin: ${this.card[choice]}`;
    if (outcome !== OUTCOME.WINNER) return { title: gain < 0 ? `${gain} puan` : 'Puan yok', text: `${text}. ${this.summary}` };
    return choice === winnerId ? { title: `Azınlıktasın, +${gain}`, text } : { title: 'Çoğunluktasın', text };
  }

  #finalInfo(player) {
    const { rank } = this.ranking.find((entry) => entry.player === player);
    return { title: rank === 1 ? 'Kazandın' : `${rank}. oldun`, text: `Toplam ${player.score} puan` };
  }

  #score({ outcome, winnerId, rows, totalVotes }) {
    if (outcome === OUTCOME.WINNER) {
      const few = rows.find((row) => row.id === winnerId).count;
      const points = this.settings.multiplier === 'scaled' ? Math.floor((totalVotes - few) / few) : 1;
      return new Map(this.vote.votersOf(winnerId).map((id) => [id, points]));
    }
    // Tek kişinin oy verdiği tur "herkes aynı" sayılmaz.
    if (outcome === OUTCOME.UNANIMOUS && this.settings.allSamePenalty && totalVotes > 1) {
      return new Map(rows.flatMap((row) => this.vote.votersOf(row.id)).map((id) => [id, -1]));
    }
    return new Map();
  }
}
