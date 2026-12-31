/** Kaos Açık Artırma, ana ekran: künyeli sandık ve her oyuncunun mühürlü teklif zarfı. */
import { h } from '../_shared/ui.js';
import { FingerPicker } from '../parmak-secici/finger-picker.js';
import { PartyScreen, hostModule } from '../shared/party-screen.js';
import { COMMON_FIELDS, rankingList } from '../shared/party-stage.js';
import { AuctionGame, PHASE, RISK, TIE, signed } from './game.js';
import manifest from './manifest.js';

const FIELDS = [
  COMMON_FIELDS.rounds,
  { key: 'budget', label: 'Başlangıç bütçesi', options: [50, 100, 200, 500].map((value) => [value, String(value)]) },
  { key: 'income', label: 'Her tur eklenen bütçe', options: [[0, 'Eklenmesin'], [10, '10'], [20, '20'], [50, '50']] },
  { key: 'risk', label: 'Riskli sandıklar', options: [[RISK.MIXED, 'Yarı yarıya'], [RISK.ALL, 'Hepsi riskli'], [RISK.NONE, 'Hiç çıkmasın']] },
  { key: 'insider', label: 'Riskli sandığın içini bir oyuncu bilsin' },
  {
    key: 'tieRule',
    label: 'En yüksek teklifler eşitse',
    options: [[TIE.EXTEND, 'Eşit kalanlar yeniden versin'], [TIE.CHOOSE, 'Choose! kurası çekilsin'], [TIE.NONE, 'Kimse alamasın']],
  },
  { ...COMMON_FIELDS.seconds, label: 'Teklif süresi' },
  ...COMMON_FIELDS.sound,
];

class AuctionScreen extends PartyScreen {
  #parts = {
    lot: h('div', 'ka__lot'),
    item: h('p', 'ka__item'),
    worth: h('p', 'ka__worth'),
    text: h('p', 'ka__text'),
    bids: h('ul', 'ka__bids'),
    draw: h('div', 'ka__draw'),
  };
  #picker = null; // Eşitlik kurası: { view, held }

  constructor(api) {
    super(api, { Game: AuctionGame, manifest, className: 'ka', style: STYLE, fields: FIELDS, pools: [] });
    const { lot, item, worth, text } = this.#parts;
    lot.append(item, worth);
    text.setAttribute('role', 'status');
  }

  destroy() {
    this.#closePicker();
    super.destroy();
  }

  render() {
    const { game, stage: { main } } = this;
    if (game.isOver) {
      this.#closePicker();
      main.replaceChildren(rankingList(game.ranking));
      return;
    }
    const { lot, item, worth, text, bids, draw } = this.#parts;
    lot.hidden = game.isSetup || Boolean(game.draw);
    item.textContent = game.chest?.item ?? '';
    worth.replaceChildren(...this.#worth());
    text.textContent = this.#message();
    bids.hidden = game.isSetup || Boolean(game.draw);
    bids.style.setProperty('--columns', game.players.size > 5 ? Math.ceil(game.players.size / 2) : game.players.size);
    bids.classList.toggle('is-crowded', game.players.size > 10);
    if (!bids.hidden) bids.replaceChildren(...[...game.players.values()].map((player) => this.#envelope(player)));
    draw.hidden = !game.draw;
    if (main.firstElementChild !== lot) main.replaceChildren(lot, text, bids, draw);
    this.#syncPicker();
  }

  #worth() {
    const { chest, phase } = this.game;
    if (!chest) return [];
    if (!chest.risk) return [coin(chest.points)];
    // Sonuç açılmadan içindeki puan sayfaya hiç yazılmaz.
    if (phase === PHASE.SETTLE) return [coin(chest.points), h('span', '', `${signed(chest.risk.good)} ya da ${signed(chest.risk.bad)} idi`)];
    return [coin(chest.risk.good), h('span', '', 'ya da'), coin(chest.risk.bad)];
  }

  #message() {
    const { game } = this;
    switch (game.phase) {
      case PHASE.SETUP: return 'Bütçeni sandıklara böl. Teklifini senden başka kimse görmez.';
      case PHASE.VAULT_OPEN:
      case PHASE.SEALED_BID: return game.insiderId ? 'İçinizden biri içinde ne olduğunu biliyor.' : 'Tekliflerinizi telefondan verin.';
      case PHASE.TIE_BREAK: {
        const names = game.tiedIds.map((id) => game.players.get(id).name).join(', ');
        return game.settings.tieRule === TIE.CHOOSE ? `Teklifler eşit: ${names}` : `Teklifler eşit. Yeniden verenler: ${names}`;
      }
      default: return game.summary;
    }
  }

  #envelope(player) {
    const { game } = this;
    const isSettled = game.phase === PHASE.SETTLE;
    const hasBid = game.progress?.has(player.id) ?? false;
    const isWinner = isSettled && game.sale.winner === player;
    const envelope = h('li', 'ka__bid');
    envelope.style.setProperty('--player', player.color);
    envelope.classList.toggle('is-sealed', hasBid);
    envelope.classList.toggle('is-open', isSettled);
    envelope.classList.toggle('is-winner', isWinner);
    envelope.classList.toggle('is-gone', !player.connected);
    const face = h('p', 'ka__face');
    if (isSettled) face.append(h('b', '', String(game.bids.get(player.id) ?? 0)));
    else if (hasBid) face.append(h('i', 'ka__seal'));
    envelope.append(face, h('p', 'ka__name', player.name), h('p', 'ka__budget', `Bütçe ${game.budgetOf(player.id)}`));
    return envelope;
  }

  // --- Eşitlikte Choose! kurası ------------------------------------------------------------------------

  #syncPicker() {
    const { draw, players } = this.game;
    if (!draw) {
      this.#closePicker();
      return;
    }
    if (!this.#picker) {
      const view = new FingerPicker({ container: this.#parts.draw, idleMs: 3000, selectMs: 2500, winnerCount: 1, allowMultipleWinners: false, cancelOnLift: true });
      view.onPick(({ winnerId }) => this.game.settleDraw(winnerId));
      this.#picker = { view, held: new Set() };
    }
    const { view, held } = this.#picker;
    for (const id of held) {
      if (draw.held.has(id)) continue;
      held.delete(id);
      view.lift(id);
    }
    for (const id of draw.held) {
      if (held.has(id)) continue;
      held.add(id);
      const { name, color } = players.get(id);
      view.press({ id, name, color });
    }
  }

  #closePicker() {
    this.#picker?.view.destroy();
    this.#picker = null;
  }
}

function coin(points) {
  return h('b', points > 0 ? 'ka__coin' : 'ka__coin is-bad', signed(points));
}

const STYLE = `
  .ka { --bg: #3a1231; --edge: #a9709b; --well: #250a1f; --panel: #4d1a42; --line: #a9709b; --mute: #dcbdd4; --brass: #e2b04a; --card: #f5ecd7; }
  .ka .party__main { align-content: center; justify-items: center; gap: clamp(.6rem, 2vh, 1.25rem); padding-inline: clamp(1rem, 3vw, 2.5rem); text-align: center; }
  .ka .party__main:has(.party__ranking) { text-align: left; }
  .ka__lot { position: relative; max-width: 100%; display: grid; justify-items: center; gap: .6rem; padding: clamp(.75rem, 2.5vh, 1.5rem) clamp(1.5rem, 5vw, 4rem); border: .3rem solid var(--ink); outline: .3rem solid var(--brass); border-radius: .4rem; background: var(--brass); color: var(--ink); }
  .ka__item { font: 700 clamp(1.4rem, min(6.5vh, 6.5vw), 3.75rem)/1.1 var(--display); text-wrap: balance; overflow-wrap: anywhere; }
  .ka__worth { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: .75rem; font-size: 1.25rem; font-weight: 700; }
  .ka__coin { min-width: 2.6em; padding: .15em .5em; border-radius: 1em; background: var(--ink); color: var(--card); font: 700 clamp(1.4rem, 4.5vh, 2.5rem)/1.2 var(--display); }
  .ka__coin.is-bad { background: #b3261e; }
  .ka__text { max-width: 60ch; font-size: clamp(1.1rem, 3.2vh, 1.65rem); font-weight: 600; text-wrap: balance; }
  .ka[data-phase='SETUP'] .ka__text { font: 700 clamp(1.4rem, 5vh, 2.75rem)/1.2 var(--display); }

  .ka__bids { width: 100%; display: grid; grid-template-columns: repeat(var(--columns), minmax(0, 13rem)); justify-content: center; gap: .75rem; margin: 0; padding: 0; list-style: none; }
  .ka__bid { min-width: 0; line-height: 1.25; }
  .ka__face { position: relative; height: clamp(3.25rem, 13vh, 7rem); display: grid; place-content: center; margin-bottom: .3rem; border: .15rem dashed var(--edge); border-radius: .3rem; transition: translate .25s; }
  .ka__face b { font: 700 clamp(1.4rem, 5vh, 2.75rem)/1 var(--display); font-variant-numeric: tabular-nums; }
  .is-sealed .ka__face { border-color: transparent; background: var(--card); overflow: hidden; }
  .is-sealed .ka__face::before { content: ''; position: absolute; inset: 0; background: #e3d3b2; clip-path: polygon(0 0, 100% 0, 50% 62%); }
  .ka__seal { position: relative; width: 2.2rem; aspect-ratio: 1; border: .25rem solid rgb(8 25 27 / .35); border-radius: 50%; background: var(--player); }
  .is-open .ka__face { border: 0; background: var(--panel); }
  .is-winner .ka__face { translate: 0 -.4rem; background: var(--player); color: var(--ink); }
  .ka__name { font-size: 1.125rem; font-weight: 700; overflow-wrap: anywhere; }
  .ka__name::before { content: ''; display: inline-block; width: .7rem; height: .7rem; margin-right: .4rem; border-radius: 50%; background: var(--player); }
  .ka__budget { font-size: 1rem; }
  .ka__bid.is-gone { opacity: .55; }
  .ka:has(.is-crowded) .ka__lot { gap: .3rem; padding-block: .6rem; }
  .ka:has(.is-crowded) .ka__item { font-size: clamp(1.3rem, min(5.2vh, 6vw), 3rem); }
  .ka__bids.is-crowded { gap: .4rem .75rem; }
  .is-crowded .ka__face { height: clamp(2.4rem, 7vh, 4rem); margin-bottom: .1rem; }
  .is-crowded .ka__face b { font-size: clamp(1.2rem, 3.5vh, 1.75rem); }
  .is-crowded .ka__seal { width: 1.5rem; }
  .ka:has(.is-crowded) .party__roster small { display: none; } /* Kapalı zarf zaten "teklif verdi" demek */
  .is-crowded .ka__name, .is-crowded .ka__budget { font-size: .9375rem; line-height: 1.15; }
  .ka .party__main:has(.picker) { grid-template-rows: auto minmax(16rem, 1fr); align-content: stretch; }
  .ka__draw { position: relative; width: 100%; border-radius: 1rem; overflow: hidden; pointer-events: none; } /* Kuraya yalnızca telefonlar girer */
  @media (max-width: 60rem) { .ka__bids, .ka__bids.is-crowded { grid-template-columns: repeat(auto-fit, minmax(min(7.5rem, 100%), 1fr)); } }
`;

export default hostModule(AuctionScreen);
