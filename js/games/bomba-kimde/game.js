/** Bomba Kimde? kuralları: kategori seçilir, bomba elden ele geçer, gizli fitil bitince tutan patlar. */
import { POOL } from '../shared/deck-tr.js';
import { TONE } from '../shared/narrator.js';
import { PartyGame } from '../shared/party-game.js';
import { TIE_RULE, shuffle } from '../shared/voting-engine.js';
import { BOMB_STATE, BOMB_TICK } from './controller.js';
import manifest from './manifest.js';

export const PHASE = Object.freeze({
  SETUP: 'SETUP',
  CATEGORY_PICK: 'CATEGORY_PICK',
  HOT_POTATO: 'HOT_POTATO', // Devir (PASS) bu evrenin içinde bir andır; ayrı ekranı olsaydı fitilden yerdi
  EXPLODE: 'EXPLODE',
  GAME_OVER: 'GAME_OVER',
});

/** Fitilin en kısa ve en uzun hâli (sn). Süre bu aralıktan rastgele çıkar. */
export const FUSE = Object.freeze({ short: [10, 25], normal: [20, 45], long: [40, 80] });

const CHOICES = 3;
const TICK_MS = [200, 1000]; // En hızlı ve en yavaş tik-tak

export class BombGame extends PartyGame {
  category = '';
  activeId = null;    // Bombayı tutan
  fuseEndsAt = null;  // Kesin patlama anı; telefonlara gönderilmez
  loser = null;       // Bombayı patlatan
  onTick = () => {};  // Ana ekran her tik-takta bombayı oynatır
  #deck;

  constructor({ deck, ...options }) {
    super({ ...options, minPlayers: manifest.minPlayers, phases: { setup: PHASE.SETUP, over: PHASE.GAME_OVER } });
    this.#deck = deck;
    this.refresh();
  }

  get question() { return 'Hangi kategori?'; }
  get redrawLabel() { return 'Başka kategoriler'; }

  // --- Can ile oynama ---------------------------------------------------------------------------

  get hasLives() { return this.settings.lives > 0; }
  /** Bombayı alabilecekler. Can modunda puan, kalan candır. */
  get alive() { return [...this.players.values()].filter((player) => !this.hasLives || player.score > 0); }
  get isLastRound() { return this.hasLives ? this.round > 0 && this.alive.length <= 1 : super.isLastRound; }
  get roundLabel() { return this.hasLives ? `Tur ${this.round}` : super.roundLabel; }
  get missingPlayers() {
    if (!this.hasLives || this.isSetup || this.isOver) return super.missingPlayers;
    return Math.max(0, 2 - this.alive.filter((player) => player.connected).length);
  }
  get canStart() { return this.missingPlayers === 0; }

  join(player) {
    const isNew = !this.players.has(player.id);
    const lives = Math.min(...this.alive.map((other) => other.score));
    super.join(player);
    if (!isNew || !this.hasLives || this.isSetup || this.isOver) return;
    this.addPoints(new Map([[player.id, Number.isFinite(lives) ? lives : this.settings.lives]]));
    this.refresh();
  }

  /** Bomba kopan telefonda beklemez. */
  leave(playerId) {
    super.leave(playerId);
    if (this.phase === PHASE.HOT_POTATO && playerId === this.activeId) this.skip();
  }

  // --- Tur ----------------------------------------------------------------------------------------

  async playRound() {
    if (this.round === 1) {
      this.loser = null;
      if (this.hasLives) this.addPoints(new Map([...this.players.keys()].map((id) => [id, this.settings.lives])));
    }
    this.category = '';
    this.activeId = null;
    this.fuseEndsAt = null;
    this.enter(PHASE.CATEGORY_PICK);
    this.category = await this.#pickCategory();
    this.vote = null;
    this.activeId = this.#firstHolder();
    this.refresh();
    await this.announce(`Kategori: ${this.category}. Bomba ${this.players.get(this.activeId).name} ile başlıyor.`, TONE.START);
    await this.#burn();

    this.loser = this.players.get(this.activeId);
    this.enter(PHASE.EXPLODE);
    this.buzz([60]);
    this.buzz([500, 80, 300], [this.loser.id]);
    this.addPoints(new Map([[this.loser.id, -1]]));
    await this.announce(this.summary, TONE.BOOM);
    await this.waitForNext();
  }

  get summary() {
    if (!this.loser) return '';
    const isOut = this.hasLives && this.loser.score <= 0;
    return `${this.loser.name} patladı.${isOut ? ' Canı bitti, elendi.' : ''}`;
  }

  phoneInfo(player) {
    const isOut = this.hasLives && !this.isSetup && player.score <= 0;
    switch (this.phase) {
      case PHASE.SETUP:
        return { title: 'Bomba Kimde?', text: 'Bomba sana gelince kategoriden bir şey söyle, sonra telefonundan devret.' };
      case PHASE.CATEGORY_PICK:
        if (!this.category) return { title: 'Kategori seçiliyor' };
        return { title: this.category, text: this.activeId === player.id ? 'Bomba sende başlıyor, hazırlan.' : `Bomba ${this.players.get(this.activeId)?.name} ile başlıyor.` };
      case PHASE.HOT_POTATO:
        return { title: `Bomba: ${this.players.get(this.activeId).name}`, text: isOut ? 'Elendin, bu oyunu izliyorsun.' : `${this.category}. Sıra sana gelebilir, cevabını hazırla.` };
      case PHASE.EXPLODE:
        if (this.loser !== player) return { title: isOut ? 'Elendin, izliyorsun' : 'Kurtuldun', text: this.summary };
        if (isOut) return { title: 'Elendin', text: 'Bomba sende patladı ve canın bitti.' };
        return { title: 'Bomba sende patladı', text: this.hasLives ? `Kalan canın: ${player.score}` : '1 puan kaybettin.' };
      default:
        return this.#finalInfo(player);
    }
  }

  phoneView(player) {
    if (this.phase !== PHASE.HOT_POTATO || player.id !== this.activeId) return null;
    return { type: BOMB_STATE, category: this.category };
  }

  async #pickCategory() {
    if (this.settings.categoryBy === 'random') return this.#deck.draw(POOL.CATEGORIES);
    for (;;) {
      const options = Array.from({ length: CHOICES }, (_, index) => ({ id: `k${index}`, label: this.#deck.draw(POOL.CATEGORIES) }));
      const result = await this.castVotes({ options, tieRule: TIE_RULE.RANDOM });
      if (result) return (options.find(({ id }) => id === result.winnerId) ?? options[0]).label;
    }
  }

  /** Bombayı son patlatan başlatır; ilk turda ya da o oynayamıyorsa kura. */
  #firstHolder() {
    const able = this.alive.filter((player) => player.connected);
    if (able.includes(this.loser)) return this.loser.id;
    return (shuffle(able)[0] ?? this.alive[0]).id;
  }

  async #burn() {
    const [min, max] = FUSE[this.settings.fuse];
    const length = Math.round((min + Math.random() * (max - min)) * 1000);
    this.fuseEndsAt = Date.now() + length;
    this.enter(PHASE.HOT_POTATO);
    let ticker = null;
    const tick = () => {
      this.narrator.signal(TONE.TICK);
      this.buzz([25], [this.activeId]);
      this.send(this.activeId, { type: BOMB_TICK });
      this.onTick();
      const left = Math.max(0, this.fuseEndsAt - Date.now()) / length;
      ticker = setTimeout(tick, TICK_MS[0] + (TICK_MS[1] - TICK_MS[0]) * left);
    };
    try {
      tick();
      for (;;) {
        await this.waitForNext({
          label: 'Devret', phoneLabel: 'Cevapladım, devret', isMidRound: true, from: [this.activeId],
          until: this.fuseEndsAt, isHidden: !this.settings.showFuse, settle: 0,
        });
        if (this.timedOut) return;
        this.#pass();
      }
    } finally {
      clearTimeout(ticker); // Oyun yarıda kapatılsa da tik-tak sussun
    }
  }

  /** Bağlı kimse kalmadıysa bomba olduğu yerde kalır. */
  #pass() {
    const ring = [...this.players.values()];
    const from = ring.findIndex((player) => player.id === this.activeId);
    const others = [...ring.slice(from + 1), ...ring.slice(0, from)].filter((player) => player.connected && this.alive.includes(player));
    const next = (this.settings.order === 'random' ? shuffle(others) : others)[0];
    if (!next) return;
    this.activeId = next.id;
    this.narrator.signal(TONE.TURN);
    this.buzz([120, 60, 120], [next.id]);
  }

  #finalInfo(player) {
    const { rank } = this.ranking.find((entry) => entry.player === player);
    const text = this.hasLives ? `Kalan canın: ${player.score}` : `Toplam ${player.score} puan`;
    return { title: rank === 1 ? 'Kazandın' : `${rank}. oldun`, text };
  }
}
