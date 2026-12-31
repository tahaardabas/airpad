/** Kaos Açık Artırma kuralları: sandık açılır, herkes gizli teklif verir, en yüksek teklif öder ve alır. */
import { TONE } from '../shared/narrator.js';
import { PartyGame } from '../shared/party-game.js';
import { shuffle } from '../shared/voting-engine.js';
import { CHESTS } from './chests.js';
import { BID_CONTROL, BID_STATE, HOLD_CONTROL, HOLD_STATE } from './controller.js';
import manifest from './manifest.js';

export const PHASE = Object.freeze({
  SETUP: 'SETUP',
  VAULT_OPEN: 'VAULT_OPEN',
  SEALED_BID: 'SEALED_BID',
  TIE_BREAK: 'TIE_BREAK',
  SETTLE: 'SETTLE',
  GAME_OVER: 'GAME_OVER',
});

export const TIE = Object.freeze({ NONE: 'none', EXTEND: 'extend', CHOOSE: 'choose' });
export const RISK = Object.freeze({ NONE: 'none', MIXED: 'mixed', ALL: 'all' });

const SETTLE_MS = 1200;
const DRAW_SECONDS = 20;

export class AuctionGame extends PartyGame {
  chest = null;        // { item, points, risk }; riskli sandığın points değeri sonuca kadar yalnızca insiderId'ye gider
  bids = new Map();    // Kapanan teklifler: id -> miktar
  sale = null;         // { winner: oyuncu|null, price, isTie }
  tiedIds = [];
  draw = null;         // Choose! kurası: { ids, held, winnerId }
  insiderId = null;
  #budgets = new Map();
  #bidding = null;     // Süren teklif toplama: { ids: null (herkes) | string[], min, amounts }
  #piles = { sure: [], risky: [] };

  constructor({ deck, ...options }) { // Sandıklar desteden değil chests.js dosyasından gelir
    super({ ...options, minPlayers: manifest.minPlayers, phases: { setup: PHASE.SETUP, over: PHASE.GAME_OVER } });
    this.refresh();
  }

  get canRedraw() { return false; }
  get closeLabel() { return 'Teklifleri kapat'; }
  budgetOf(playerId) { return this.#budgets.get(playerId) ?? this.settings.budget; }

  /** Yalnızca kaç kişinin teklif verdiği; miktarlar sonuca kadar kimseye gösterilmez. */
  get progress() {
    if (!this.#bidding) return super.progress;
    const { amounts } = this.#bidding;
    const total = this.connected.filter((player) => this.#mayBid(player.id) || amounts.has(player.id)).length;
    return { done: amounts.size, total: Math.max(total, amounts.size), has: (id) => amounts.has(id), countLabel: 'teklif geldi', doneLabel: 'Teklif verdi' };
  }

  async playRound() {
    this.#openVault();
    this.enter(PHASE.VAULT_OPEN);
    await this.announce(this.chestText, TONE.START);

    this.phase = PHASE.SEALED_BID;
    this.bids = await this.#collectBids();
    const winnerId = await this.#settleTie();
    const winner = this.players.get(winnerId) ?? null;
    this.sale = { winner, price: winner ? this.bids.get(winnerId) : 0, isTie: this.tiedIds.length > 1 };
    if (winner) {
      this.#budgets.set(winnerId, this.budgetOf(winnerId) - this.sale.price);
      this.addPoints(new Map([[winnerId, this.chest.points]]));
    }
    this.enter(PHASE.SETTLE);
    if (winner) this.buzz(this.chest.points > 0 ? [120, 60, 120] : [400], [winnerId]);
    await this.announce(this.summary, !winner || this.chest.points < 0 ? TONE.FAIL : TONE.SUCCESS);
    await this.waitForNext();
  }

  get chestText() {
    const { item, points, risk } = this.chest;
    if (!risk) return `${item}. Değeri ${signed(points)} puan.`;
    const hint = this.insiderId ? ' İçinizden biri içinde ne olduğunu biliyor.' : '';
    return `${item}. İçinden ya ${signed(risk.good)} ya ${signed(risk.bad)} puan çıkacak.${hint}`;
  }

  get summary() {
    if (!this.sale) return '';
    const { winner, price, isTie } = this.sale;
    if (winner) return `${winner.name} sandığı ${price} karşılığında aldı. İçinden ${signed(this.chest.points)} puan çıktı.`;
    return isTie ? 'En yüksek teklifler eşit kaldı. Sandık kimseye gitmedi.' : 'Kimse teklif vermedi. Sandık kimseye gitmedi.';
  }

  // --- Telefon --------------------------------------------------------------------------------------

  phoneMessage(player) { return this.isSetup || this.isOver ? null : `Bütçen: ${this.budgetOf(player.id)}`; }

  phoneView(player) {
    if (this.draw?.ids.includes(player.id)) {
      return { type: HOLD_STATE, title: 'Teklifler eşit', text: 'Sandık için parmağını basılı tut. Kura basılı tutanlar arasından seçer.' };
    }
    if (!this.#bidding || !this.#mayBid(player.id)) return null;
    const { min, amounts } = this.#bidding;
    return {
      type: BID_STATE,
      question: this.chest.item,
      worth: this.chest.risk ? `${signed(this.chest.risk.good)} ya da ${signed(this.chest.risk.bad)} puan` : `${signed(this.chest.points)} puan`,
      note: this.#noteFor(player.id),
      min,
      max: this.budgetOf(player.id),
      amount: amounts.get(player.id) ?? null,
      doneCount: amounts.size,
      bidderCount: this.progress.total,
    };
  }

  phoneInfo(player) {
    switch (this.phase) {
      case PHASE.SETUP: return { title: 'Kaos Açık Artırma', text: 'Bütçeni sandıklara böl. Teklifini senden başka kimse görmez.' };
      case PHASE.VAULT_OPEN: return { title: this.chest.item, text: this.#noteFor(player.id) ?? 'Birazdan teklif vereceksin.' };
      case PHASE.TIE_BREAK: return { title: 'Teklifler eşit', text: `Eşit kalanlar: ${this.tiedIds.map((id) => this.players.get(id).name).join(', ')}` };
      case PHASE.SETTLE: return this.#resultInfo(player);
      case PHASE.GAME_OVER: return this.#finalInfo(player);
      default: return { title: this.chest?.item ?? '', text: 'Teklifler kapandı.' };
    }
  }

  takeInput(playerId, control, content) {
    if (control === HOLD_CONTROL && this.draw?.ids.includes(playerId)) {
      if (content === '1') this.draw.held.add(playerId);
      else this.draw.held.delete(playerId);
      return true;
    }
    if (control !== BID_CONTROL || !this.#bidding || !this.#mayBid(playerId) || !/^\d{1,6}$/.test(content)) return false;
    const amount = Number(content);
    if (amount < this.#bidding.min || amount > this.budgetOf(playerId)) return false;
    this.#bidding.amounts.set(playerId, amount);
    return true;
  }

  leave(playerId) {
    this.draw?.held.delete(playerId);
    super.leave(playerId);
  }

  /** Ana ekrandaki Choose! kurasının sonucu. */
  settleDraw(playerId) {
    if (!this.draw?.ids.includes(playerId)) return;
    this.draw.winnerId = playerId;
    this.poke();
  }

  // --- İç işleyiş -------------------------------------------------------------------------------------

  #mayBid(playerId) { return this.#bidding.ids === null || this.#bidding.ids.includes(playerId); }

  #noteFor(playerId) {
    if (playerId !== this.insiderId) return null;
    return `Yalnızca sen biliyorsun: içinden ${signed(this.chest.points)} puan çıkacak.`;
  }

  #openVault() {
    if (this.round === 1) this.#budgets.clear();
    for (const { id } of this.players.values()) {
      this.#budgets.set(id, this.budgetOf(id) + (this.round > 1 ? this.settings.income : 0));
    }
    this.bids = new Map();
    this.sale = null;
    this.draw = null;
    this.tiedIds = [];
    this.#bidding = null;
    const { risk, insider } = this.settings;
    const isRisky = risk === RISK.ALL || (risk === RISK.MIXED && Math.random() < 0.5);
    const card = this.#drawChest(isRisky ? 'risky' : 'sure');
    this.chest = isRisky ? { ...card, points: Math.random() < 0.5 ? card.risk.good : card.risk.bad } : { ...card, risk: null };
    this.insiderId = isRisky && insider ? shuffle(this.connected)[0]?.id ?? null : null;
  }

  #drawChest(kind) {
    if (!this.#piles[kind].length) this.#piles[kind] = shuffle(CHESTS.filter((chest) => Boolean(chest.risk) === (kind === 'risky')));
    return this.#piles[kind].pop();
  }

  async #collectBids(ids = null, min = 0) {
    const amounts = new Map();
    this.#bidding = { ids, min, amounts };
    this.buzz([50], ids);
    const isDone = () => {
      const awaited = this.connected.filter((player) => this.#mayBid(player.id));
      return awaited.length > 0 && awaited.every((player) => amounts.has(player.id));
    };
    await this.pause({ seconds: this.settings.seconds, isDone, settle: SETTLE_MS });
    this.#bidding = null;
    return amounts;
  }

  /** @returns {Promise<string|null>} Sandığı alacak oyuncu */
  async #settleTie() {
    this.tiedIds = this.#highest();
    if (this.tiedIds.length <= 1 || this.settings.tieRule === TIE.NONE) return this.#onlyOne();
    this.enter(PHASE.TIE_BREAK);
    const names = this.tiedIds.map((id) => this.players.get(id).name).join(', ');
    if (this.settings.tieRule === TIE.CHOOSE) {
      await this.announce(`Teklifler eşit. ${names}, telefonunuza basılı tutun.`, TONE.ALERT);
      return this.#chooseOne();
    }
    await this.announce(`Teklifler eşit. ${names}, yeniden teklif verin.`, TONE.ALERT);
    const raised = await this.#collectBids(this.tiedIds, this.bids.get(this.tiedIds[0]));
    for (const [id, amount] of raised) this.bids.set(id, amount);
    this.tiedIds = this.#highest();
    return this.#onlyOne();
  }

  #onlyOne() { return this.tiedIds.length === 1 ? this.tiedIds[0] : null; }

  #highest() {
    const top = Math.max(0, ...this.bids.values());
    return top === 0 ? [] : [...this.bids.keys()].filter((id) => this.bids.get(id) === top);
  }

  /** Kurayı ana ekran çeker (settleDraw). Süre dolarsa basılı tutanlardan, kimse tutmuyorsa hepsinden biri seçilir. */
  async #chooseOne() {
    const draw = { ids: this.tiedIds, held: new Set(), winnerId: null };
    this.draw = draw;
    this.buzz([120, 60, 120], draw.ids);
    await this.pause({ seconds: DRAW_SECONDS, isDone: () => draw.winnerId !== null, settle: 2000 });
    this.draw = null;
    return draw.winnerId ?? shuffle(draw.held.size ? [...draw.held] : draw.ids)[0];
  }

  #resultInfo(player) {
    const { winner } = this.sale;
    const mine = this.bids.get(player.id) ?? 0;
    if (winner === player) {
      return { title: `Sandık senin, ${signed(this.chest.points)} puan`, text: `${this.sale.price} ödedin. Kalan bütçen: ${this.budgetOf(player.id)}` };
    }
    return { title: this.summary, text: `Teklifin: ${mine}` };
  }

  #finalInfo(player) {
    const { rank } = this.ranking.find((entry) => entry.player === player);
    return { title: rank === 1 ? 'Kazandın' : `${rank}. oldun`, text: `Toplam ${player.score} puan` };
  }
}

export function signed(points) {
  return points > 0 ? `+${points}` : String(points);
}
