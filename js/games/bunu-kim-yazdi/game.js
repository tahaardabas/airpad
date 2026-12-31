/** Bunu Kim Yazdı? kuralları: herkes bir cümle yazar, cümleler karışık ve adsız okunur, yazanı tahmin edilir. */
import { POOL } from '../shared/deck-tr.js';
import { TONE } from '../shared/narrator.js';
import { PartyGame } from '../shared/party-game.js';
import { playerOptions, shuffle } from '../shared/voting-engine.js';
import manifest from './manifest.js';

export const PHASE = Object.freeze({
  SETUP: 'SETUP',
  WRITE: 'WRITE',
  SHUFFLE_READ: 'SHUFFLE_READ',
  GUESS_VOTE: 'GUESS_VOTE',
  REVEAL: 'REVEAL',
  GAME_OVER: 'GAME_OVER',
});

const MAX_TEXT = 120;
const MIN_ENTRIES = 3; // İki cümlede herkes kendininkini bildiği için cevap ortadadır

export class WhoWroteGame extends PartyGame {
  topic = '';
  entries = [];      // Okunma sırasıyla { authorId, text }. Yazan, sonuç açılana kadar ekrana verilmez.
  index = 0;
  gains = new Map(); // Bu cümlede puan alanlar: oyuncu -> puan
  #deck;

  constructor({ deck, ...options }) {
    super({ ...options, minPlayers: manifest.minPlayers, phases: { setup: PHASE.SETUP, over: PHASE.GAME_OVER } });
    this.#deck = deck;
    this.refresh();
  }

  get question() { return 'Bunu kim yazdı?'; }
  get entry() { return this.entries[this.index] ?? null; }
  get author() { return this.players.get(this.entry?.authorId) ?? null; }
  get redrawLabel() { return this.isWriting ? 'Başka konu' : 'Bu cümleyi atla'; }

  /** Cümle yazmayan bu turun dışındadır. */
  mayVote(playerId) { return this.entries.some((entry) => entry.authorId === playerId); }

  async playRound() {
    await this.#write();
    if (!this.entries.length) {
      this.enter(PHASE.REVEAL);
      await this.announce(this.summary, TONE.FAIL);
      await this.waitForNext();
      return;
    }
    for (this.index = 0; this.index < this.entries.length; this.index += 1) await this.#guess();
  }

  /** Sesli okunan sonuç */
  get summary() { return this.entry && this.vote?.result ? `Yazan: ${this.author.name}. ${this.outcome}` : this.outcome; }

  /** Kaç kişinin bildiği; ekranda yazanın adının altında durur. */
  get outcome() {
    if (!this.entry) return 'Yeterince cümle gelmedi, bu tur tahminsiz geçiyor.';
    if (!this.vote?.result) return '';
    const { totalVotes } = this.vote.result;
    const right = this.vote.votersOf(this.entry.authorId).length;
    if (!totalVotes) return 'Kimse tahmin etmedi.';
    if (right === totalVotes) return 'Herkes bildi.';
    return right === 0 ? 'Kimse bilemedi.' : `${right} kişi bildi, ${totalVotes - right} kişi yanıldı.`;
  }

  phoneInfo(player) {
    switch (this.phase) {
      case PHASE.SETUP: return { title: 'Bunu Kim Yazdı?', text: 'Telefonundan kısa bir cümle yazacaksın. Kimseye gösterme.' };
      case PHASE.WRITE: return { title: this.topic, text: 'Birazdan yazmaya başlayacaksın.' };
      case PHASE.SHUFFLE_READ: return { title: 'Ana ekranı dinle', text: this.#isAuthor(player) ? 'Bu senin cümlen. Belli etme.' : '' };
      case PHASE.GAME_OVER: return this.#finalInfo(player);
      default: return this.#resultInfo(player);
    }
  }

  phoneNote(player) {
    return this.#isAuthor(player) ? 'Bu senin cümlen. Belli olmasın diye sen de birini seç, oyun sayılmaz.' : null;
  }

  async #write() {
    let texts = null;
    while (!texts) {
      this.vote = null;
      this.entries = [];
      this.index = 0;
      this.gains = new Map();
      this.topic = this.#deck.draw(POOL.TOPICS);
      this.enter(PHASE.WRITE);
      await this.announce(this.topic, TONE.START);
      this.buzz([50]);
      texts = await this.collectTexts({
        question: this.topic,
        hint: 'Cümlen adın yazmadan okunacak.',
        placeholder: 'Kısa bir cümle yaz',
        maxLength: MAX_TEXT,
        seconds: this.settings.writeSeconds,
      });
    }
    if (texts.size >= MIN_ENTRIES) this.entries = shuffle([...texts].map(([authorId, text]) => ({ authorId, text })));
  }

  async #guess() {
    this.vote = null;
    this.gains = new Map();
    this.enter(PHASE.SHUFFLE_READ);
    await this.announce(this.entry.text, TONE.TURN);
    this.phase = PHASE.GUESS_VOTE;
    const result = await this.castVotes({
      options: playerOptions(this.entries.map((entry) => this.players.get(entry.authorId)).sort((a, b) => a.name.localeCompare(b.name, 'tr'))),
      allowSelfVote: false,
      anonymous: this.settings.anonymous,
      uncounted: [this.entry.authorId],
    });
    if (!result) return; // Ana ekran bu cümleyi atladı
    this.gains = this.#score(result);
    this.enter(PHASE.REVEAL);
    await this.announce(this.summary, TONE.REVEAL);
    this.addPoints(this.gains);
    this.refresh();
    this.buzz([120, 60, 120], [...this.gains.keys()]);
    const hasMore = this.index < this.entries.length - 1;
    await this.waitForNext(hasMore ? { label: 'Sonraki cümle', isMidRound: true } : {});
  }

  #score({ totalVotes }) {
    const { authorId } = this.entry;
    const right = this.vote.votersOf(authorId);
    const fooled = totalVotes - right.length;
    const gains = new Map(right.map((id) => [id, 1]));
    const bonus = { off: 0, flat: Math.min(1, fooled), each: fooled }[this.settings.authorBonus];
    if (bonus) gains.set(authorId, bonus);
    return gains;
  }

  #isAuthor(player) { return this.entry?.authorId === player.id; }

  #resultInfo(player) {
    if (!this.entry) return { title: 'Tahmin yok', text: this.summary };
    const gain = this.gains.get(player.id);
    const points = gain ? `, +${gain}` : '';
    const choice = this.players.get(this.vote?.choiceOf(player.id));
    const written = `Yazan: ${this.author.name}`;
    if (this.#isAuthor(player)) {
      const fooled = this.vote.result.totalVotes - this.vote.votersOf(player.id).length;
      return { title: fooled ? `${fooled} kişi yanıldı${points}` : 'Kimseyi yanıltamadın', text: 'Bu senin cümlendi.' };
    }
    if (!choice) return { title: written, text: this.mayVote(player.id) ? 'Tahmin etmedin.' : 'Bu tur cümle yazmadın.' };
    return { title: gain ? `Doğru bildin${points}` : 'Yanıldın', text: gain ? written : `${written}. Tahminin: ${choice.name}` };
  }

  #finalInfo(player) {
    const { rank } = this.ranking.find((entry) => entry.player === player);
    return { title: rank === 1 ? 'Kazandın' : `${rank}. oldun`, text: `Toplam ${player.score} puan` };
  }
}
