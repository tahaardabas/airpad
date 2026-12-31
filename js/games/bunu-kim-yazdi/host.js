/** Bunu Kim Yazdı?, ana ekran: yalan makinesi kâğıdı. Gelen her tahmin çizgiyi oynatır, yanılanlar sonuçta zıplatır. */
import { h } from '../_shared/ui.js';
import { POOL } from '../shared/deck-tr.js';
import { PartyScreen, hostModule } from '../shared/party-screen.js';
import { COMMON_FIELDS, rankingList } from '../shared/party-stage.js';
import { PHASE, WhoWroteGame } from './game.js';
import manifest from './manifest.js';

const FIELDS = [
  { ...COMMON_FIELDS.rounds, options: [1, 2, 3, 4, 5, 6].map((value) => [value, String(value)]) },
  { key: 'writeSeconds', label: 'Yazma süresi', options: [45, 60, 90, 120, 180].map((value) => [value, `${value} saniye`]) },
  { ...COMMON_FIELDS.seconds, label: 'Tahmin süresi' },
  { key: 'authorBonus', label: 'Yanıltan yazar', options: [['flat', '1 puan alsın'], ['each', 'Kişi başına 1 puan'], ['off', 'Puan almasın']] },
  { key: 'anonymous', label: 'Kimin ne tahmin ettiği gizli kalsın' },
  ...COMMON_FIELDS.sound,
];

const PULSE = { flat: 'M0 40H100', tick: 'M0 40H34L41 31L48 47L54 40H100', spike: 'M0 40H24L33 45L42 4L53 58L61 33L67 40H100' };

class WhoWroteScreen extends PartyScreen {
  #drawn = ''; // Çizginin son hâli; değişmedikçe yeniden çizilmez ki sıçrama baştan oynamasın
  #parts = {
    count: h('p', 'by__count'),
    text: h('p', 'by__text'),
    author: h('p', 'by__author'),
    trace: h('ul', 'by__trace'),
    summary: h('p', 'by__summary'),
  };

  constructor(api) {
    super(api, {
      Game: WhoWroteGame,
      manifest,
      className: 'by',
      style: STYLE,
      fields: FIELDS,
      pools: [[POOL.TOPICS, 'Konu', 'En son neye çok güldün?\nTatilde başına gelen bir aksilik']],
    });
    this.#parts.summary.setAttribute('role', 'status');
  }

  render() {
    const { game, stage: { main } } = this;
    if (game.isOver) {
      main.replaceChildren(rankingList(game.ranking));
      return;
    }
    const { count, text, author, trace, summary } = this.#parts;
    const isRevealed = game.phase === PHASE.REVEAL;
    const { entry } = game;

    count.textContent = entry ? `Cümle ${game.index + 1}/${game.entries.length}, konu: ${game.topic}` : '';
    text.textContent = game.isSetup ? 'Yaz, sakla, kimin yazdığını bul.' : entry?.text ?? (isRevealed ? '' : game.topic);
    text.classList.toggle('is-quote', Boolean(entry));
    text.classList.toggle('is-long', text.textContent.length > 60);
    author.textContent = isRevealed && entry ? game.author.name : '';
    author.style.setProperty('--player', game.author?.color ?? 'transparent');
    summary.textContent = isRevealed ? game.outcome : game.phase === PHASE.WRITE ? 'Telefonuna bir cümle yaz. Adın yazmadan okunacak.' : '';
    trace.hidden = !entry;
    if (entry) this.#draw(trace);
    const nodes = [count, text, author, trace, summary];
    if (nodes.some((node, index) => main.children[index] !== node)) main.replaceChildren(...nodes);
  }

  #draw(trace) {
    const pulses = this.#pulses();
    const drawn = `${this.game.round}.${this.game.index} ${JSON.stringify(pulses)}`;
    if (drawn === this.#drawn) return;
    this.#drawn = drawn;
    trace.replaceChildren(...pulses.map(pulse));
  }

  /** Tahmin sürerken kimin oy verdiği değil, yalnızca kaç oy geldiği görünür. */
  #pulses() {
    const { game } = this;
    if (game.phase !== PHASE.REVEAL) {
      const { done = 0, total = 1 } = game.progress ?? {};
      return Array.from({ length: Math.max(1, total) }, (_, index) => ({ shape: index < done ? 'tick' : 'flat' }));
    }
    const { authorId } = game.entry;
    const rows = game.vote.result.rows.flatMap((row) => Array.from({ length: row.count }, (_, index) => (
      { isRight: row.id === authorId, voter: game.players.get(row.voterIds?.[index]), guess: row.label }
    )));
    if (!rows.length) return [{ shape: 'flat' }];
    return rows.sort((a, b) => b.isRight - a.isRight).map(({ isRight, voter, guess }) => ({
      shape: isRight ? 'flat' : 'spike',
      name: voter?.name,
      color: voter?.color,
      note: isRight ? 'Bildi' : voter ? `${guess} dedi` : 'Yanıldı',
    }));
  }
}

function pulse({ shape, name, color, note }) {
  const item = h('li', `is-${shape}`);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 100 60');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', PULSE[shape]);
  svg.append(path);
  item.append(svg);
  if (name) {
    const tag = h('b', '', name);
    tag.style.setProperty('--player', color);
    item.append(tag);
  }
  if (note) item.append(h('small', '', note));
  return item;
}

const STYLE = `
  .by { --bg: #dcebe2; --fg: #14213d; --edge: #6b7fa3; --well: #14213d; --panel: #24355c; --line: #6b7fa3; --mute: #b9c6df; --needle: #c4123f;
    background: repeating-linear-gradient(0deg, transparent 0 1.9rem, #bcd6c7 1.9rem 2rem), repeating-linear-gradient(90deg, transparent 0 1.9rem, #bcd6c7 1.9rem 2rem), var(--bg); }
  .by .party__button { background: var(--bg); }
  .by .party__button:hover { background: #fff; }
  .by .party__warning { color: var(--needle); }
  .by .party__main { align-content: center; justify-items: start; gap: 1rem; padding-inline: clamp(1rem, 3vw, 2.5rem); }
  .by .party__main p:empty { display: none; }
  .by__count { font-size: 1.25rem; font-weight: 600; }
  .by__text { max-width: 24ch; font: 700 clamp(1.75rem, min(8.5vh, 7vw), 5.5rem)/1.12 var(--display); text-wrap: balance; overflow-wrap: anywhere; }
  .by__text.is-quote::before { content: '“'; }
  .by__text.is-quote::after { content: '”'; }
  .by__text.is-long { max-width: 40ch; font-size: clamp(1.4rem, min(5.6vh, 5.5vw), 3.5rem); }
  .by__author { padding: .2rem 1.25rem .35rem; border-radius: .6rem; background: var(--player); box-shadow: inset 0 0 0 .2rem var(--fg); color: var(--ink); font: 700 clamp(1.5rem, 6vh, 3.5rem)/1.25 var(--display); overflow-wrap: anywhere; }
  .by[data-phase='REVEAL'] .party__main { gap: .6rem; }
  .by[data-phase='REVEAL'] .by__text { font-size: clamp(1.25rem, 4vh, 2.25rem); max-width: 50ch; }
  .by__summary { font-size: clamp(1.1rem, 3vh, 1.6rem); font-weight: 600; }

  .by__trace { display: flex; justify-self: stretch; margin: 0 calc(-1 * clamp(1rem, 3vw, 2.5rem)); padding: 0; list-style: none; }
  .by__trace li { flex: 1 1 0; min-width: 0; display: grid; justify-items: center; align-content: start; text-align: center; }
  .by__trace svg { width: 100%; height: clamp(4rem, 13vh, 8rem); overflow: visible; }
  .by__trace path { fill: none; stroke: var(--needle); stroke-width: .22rem; stroke-linejoin: round; vector-effect: non-scaling-stroke; }
  .by__trace .is-spike path { transform-origin: 0 40px; animation: by-jump .5s cubic-bezier(.3, 1.6, .5, 1) backwards; }
  .by__trace b { max-width: 96%; padding: .05rem .5rem; border-radius: .35rem; background: var(--player); color: var(--ink); line-height: 1.3; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .by[data-phase='REVEAL'] .by__trace svg { height: clamp(4rem, 11vh, 7rem); }
  .by__trace small { font-size: .9375rem; font-weight: 600; line-height: 1.25; overflow-wrap: anywhere; }
  @keyframes by-jump { from { transform: scaleY(0); } }
  @media (max-width: 44rem) {
    .by[data-phase='REVEAL'] .by__trace { overflow-x: auto; }
    .by[data-phase='REVEAL'] .by__trace li { min-width: 5rem; }
  }
`;

export default hostModule(WhoWroteScreen);
