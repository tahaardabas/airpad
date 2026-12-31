/** Azınlık Kazanır, ana ekran: ikiye bölünmüş sahne. Sonuçta çizgi, kalabalık tarafa yer açar. */
import { h } from '../_shared/ui.js';
import { POOL } from '../shared/deck-tr.js';
import { PartyScreen, hostModule } from '../shared/party-screen.js';
import { COMMON_FIELDS, rankingList } from '../shared/party-stage.js';
import { MinorityGame, PHASE, SIDE_COLOR } from './game.js';
import manifest from './manifest.js';

const FIELDS = [
  COMMON_FIELDS.rounds,
  COMMON_FIELDS.seconds,
  { key: 'multiplier', label: 'Azınlığın puanı', options: [['flat', 'Herkese 1 puan'], ['scaled', 'Azınlık küçüldükçe artar']] },
  { key: 'allSamePenalty', label: 'Herkes aynıysa 1 puan silinsin' },
  { key: 'anonymous', label: 'Kimin neyi seçtiği gizli kalsın' },
  ...COMMON_FIELDS.sound,
];

class MinorityScreen extends PartyScreen {
  #sides = { a: this.#side('a'), b: this.#side('b') };
  #split = h('div', 'az__split');
  #summary = h('p', 'az__summary');

  constructor(api) {
    super(api, {
      Game: MinorityGame,
      manifest,
      className: 'az',
      style: STYLE,
      fields: FIELDS,
      pools: [[POOL.DILEMMAS, 'İkilem', 'Uçmak | Görünmez olmak\nPazar sabahı | Cuma akşamı']],
    });
    this.#split.append(this.#sides.a.root, h('p', 'az__or', 'ya da'), this.#sides.b.root);
    this.#summary.setAttribute('role', 'status');
  }

  #side(id) {
    const root = h('div', 'az__side');
    root.style.setProperty('--side', SIDE_COLOR[id]);
    const parts = { root, label: h('p', 'az__label'), count: h('p', 'az__count'), people: h('ul', 'az__people') };
    root.append(parts.label, parts.count, parts.people);
    return parts;
  }

  render() {
    const { game, stage: { main } } = this;
    if (game.isSetup) {
      main.replaceChildren(h('p', 'az__intro', 'Kalabalığın gitmediği tarafı bul.'));
    } else if (game.isOver) {
      main.replaceChildren(rankingList(game.ranking));
    } else {
      this.#renderSplit(main);
    }
  }

  #renderSplit(main) {
    const { game } = this;
    if (main.firstElementChild !== this.#split) main.replaceChildren(this.#split, this.#summary);
    const result = [PHASE.TALLY, PHASE.SCORE].includes(game.phase) ? game.vote.result : null;
    this.#split.classList.toggle('is-counted', Boolean(result));
    this.#summary.textContent = result ? game.summary : '';

    // En uzun sözcük satıra sığsın, iki seçenek de aynı boyda yazılsın.
    this.#split.style.setProperty('--longest', longestWord(`${game.card.a} ${game.card.b}`));
    for (const id of ['a', 'b']) {
      const side = this.#sides[id];
      const row = result?.rows.find((entry) => entry.id === id);
      side.label.textContent = game.card[id];
      side.count.textContent = row ? `${row.count} kişi` : '';
      side.root.classList.toggle('is-winner', result?.winnerId === id);
      side.root.classList.toggle('is-loser', Boolean(result?.winnerId) && result.winnerId !== id);
      // Uçta kalan taraf da okunacak kadar yer tutar.
      this.#split.style.setProperty(`--${id}`, row ? `${Math.max(0.28, Math.min(0.72, result.totalVotes ? row.share : 0.5))}fr` : '1fr');
      side.people.replaceChildren(...(row?.voterIds ?? []).map((playerId) => this.#person(playerId)));
    }
  }

  #person(playerId) {
    const { name, color } = this.game.players.get(playerId);
    const item = h('li', '', name);
    item.style.setProperty('--player', color);
    const gain = this.game.phase === PHASE.SCORE ? this.game.gains.get(playerId) : 0;
    if (gain) item.append(h('b', '', gain > 0 ? `+${gain}` : String(gain)));
    return item;
  }
}

function longestWord(text) {
  return Math.max(6, ...text.split(' ').map((word) => word.length));
}

const STYLE = `
  .az { --bg: var(--ink); --edge: #5b6f72; }
  .az__intro { align-self: center; padding-inline: clamp(1rem, 3vw, 2.5rem); max-width: 18ch; font: 700 clamp(1.75rem, min(8vh, 9vw), 5rem)/1.1 var(--display); text-wrap: balance; }
  .az .party__main { position: relative; }
  .az__split { position: relative; display: grid; grid-template-columns: minmax(0, var(--a, 1fr)) minmax(0, var(--b, 1fr)); min-height: 18rem; transition: grid-template-columns .9s cubic-bezier(.3, 1.3, .5, 1); }
  .az__side { container-type: inline-size; display: grid; align-content: center; justify-items: center; gap: 1rem; padding: 1.5rem clamp(1rem, 4vw, 4rem); background: var(--side); color: var(--ink); text-align: center; transition: background-color .6s, color .6s; }
  .az__label { font: 700 clamp(1.25rem, min(105cqw / var(--longest), 13vh), 7rem)/1.1 var(--display); text-wrap: balance; overflow-wrap: break-word; }
  .az__count:empty, .az__people:empty { display: none; }
  .az__count { font-size: clamp(1.1rem, 3vh, 1.75rem); font-weight: 700; }
  .az__side.is-loser { background: var(--panel); color: var(--side); }
  .az__or { position: absolute; top: 50%; left: 50%; translate: -50% -50%; display: grid; place-items: center; width: 5.5rem; aspect-ratio: 1; border-radius: 50%; background: var(--ink); color: var(--paper); font-weight: 700; }
  .is-counted .az__or { display: none; }
  .az__people { display: flex; flex-wrap: wrap; justify-content: center; gap: .4rem; margin: 0; padding: 0; list-style: none; }
  .az__people li { padding: .2rem .7rem; border-radius: .45rem; border: .15rem solid var(--ink); background: var(--player); color: var(--ink); font-weight: 700; }
  .az__people b { margin-left: .4rem; font-family: var(--display); }
  .az__summary { position: absolute; inset: 0 0 auto; justify-self: center; max-width: 90%; padding: .5rem 1.25rem 0.65rem; border-radius: 0 0 .9rem .9rem; background: var(--ink); color: var(--paper); font: 700 clamp(1.1rem, 3vh, 1.75rem)/1.25 var(--display); text-align: center; text-wrap: balance; }
  .az__summary:empty { display: none; }
  @media (max-width: 44rem) {
    .az .party__main { grid-template-rows: auto minmax(0, 1fr); }
    .az__split { grid-row: 2; grid-template: minmax(min-content, var(--a, 1fr)) minmax(min-content, var(--b, 1fr)) / minmax(0, 1fr); }
    .az__side { gap: .6rem; padding-block: 1rem; }
    .az__summary { position: static; grid-row: 1; justify-self: stretch; max-width: none; border-radius: 0; text-align: left; }
  }
`;

export default hostModule(MinorityScreen);
