/** Oyuncu Oylama, ana ekran: soru, sonra her oyuncunun üstünde yığılan oy pusulaları. */
import { button, h } from '../_shared/ui.js';
import { POOL } from '../shared/deck-tr.js';
import { PartyScreen, hostModule } from '../shared/party-screen.js';
import { COMMON_FIELDS, rankingList } from '../shared/party-stage.js';
import { TIE_RULE } from '../shared/voting-engine.js';
import { MAX_QUESTION, MODE, PHASE, PlayerVoteGame, signed } from './game.js';
import manifest from './manifest.js';

const FIELDS = [
  COMMON_FIELDS.rounds,
  COMMON_FIELDS.seconds,
  {
    key: 'tieRule',
    label: 'Oylar eşitse',
    options: [
      [TIE_RULE.RANDOM, 'Kura çekilsin'], [TIE_RULE.REVOTE, 'Yeniden oylansın'],
      [TIE_RULE.MINORITY, 'En az oy alan seçilsin'], [TIE_RULE.NONE, 'Kimse seçilmesin'],
    ],
  },
  { key: 'awardPoints', label: 'Seçilen oyuncu 1 puan alsın' },
  { key: 'allowSelfVote', label: 'Kendine oy verilebilsin' },
  { key: 'anonymous', label: 'Kimin kime oy verdiği gizli kalsın' },
  ...COMMON_FIELDS.sound,
];

const MODES = [
  [MODE.MOST, 'En…', 'En geç kalan kim?'],
  [MODE.GIVE, 'Kime verilir?', 'Seçilen ödülü rozet olarak taşır.'],
  [MODE.CHEST, 'Ödül/Ceza Sandığı', 'Sandıktan artı da çıkar, eksi de.'],
  [MODE.FREE, 'Kendi sorun', 'Soruyu buraya sen yaz.'],
];

class PlayerVoteScreen extends PartyScreen {
  #parts = {
    ranking: h('div', 'oo__ranking'),
    question: h('p', 'oo__question'),
    chart: h('ul', 'oo__chart'),
    summary: h('p', 'oo__summary'),
    modes: h('div', 'oo__modes'),
    free: h('label', 'oo__free', 'Soru'),
    input: h('input'),
  };
  #shownResult = null;

  constructor(api) {
    super(api, {
      Game: PlayerVoteGame,
      manifest,
      className: 'oo',
      style: STYLE,
      fields: FIELDS,
      pools: [
        [POOL.MOST, '"En…" sorusu', 'En çok kim güldürür?\nTatili kim planlar?'],
        [POOL.GIVE, 'Ödül', 'Yılın Çaycısı Ödülü\nAltın Kumanda Kupası'],
      ],
    });
    this.#build();
  }

  /** Parçalar bir kez kurulur ve gizlenip açılır; soru yazılırken ekran tazelense de imleç kaybolmaz. */
  #build() {
    const { ranking, question, chart, summary, modes, free, input } = this.#parts;
    modes.setAttribute('role', 'group');
    modes.setAttribute('aria-label', 'Oylama türü');
    modes.append(...MODES.map(([mode, name, hint]) => {
      const choice = button('', 'oo__mode', () => {
        this.game.setMode(mode);
        if (mode === MODE.FREE) input.focus();
      });
      choice.dataset.mode = mode;
      choice.append(h('b', '', name), h('span', '', hint));
      return choice;
    }));
    input.type = 'text';
    input.maxLength = MAX_QUESTION;
    input.placeholder = 'Hesabı bugün kim ödesin?';
    input.autocomplete = 'off';
    input.addEventListener('input', () => this.game.setFreeQuestion(input.value));
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      if (this.game.isWaitingForNext) this.game.next();
      else this.game.start();
    });
    free.append(input);
    summary.setAttribute('role', 'status');
    this.stage.main.append(ranking, question, chart, summary, modes, free);
  }

  render() {
    const { game } = this;
    const { ranking, question, chart, summary, modes, free, input } = this.#parts;

    const isVoting = game.phase === PHASE.CAST_VOTE;
    const hasResult = game.phase === PHASE.TALLY || game.phase === PHASE.APPLY_EFFECT;
    const picksMode = game.isSetup || (game.isWaitingForNext && !game.isLastRound);

    ranking.hidden = !game.isOver;
    ranking.replaceChildren(...(game.isOver ? [rankingList(game.ranking)] : []));
    question.hidden = !isVoting && !hasResult;
    question.textContent = game.question;
    chart.hidden = !hasResult;
    summary.hidden = !hasResult;
    modes.hidden = !picksMode;
    for (const choice of modes.children) choice.setAttribute('aria-pressed', String(choice.dataset.mode === game.mode));
    free.hidden = !picksMode || game.mode !== MODE.FREE;
    if (input.value !== game.freeQuestion) input.value = game.freeQuestion;

    if (!hasResult) {
      this.#shownResult = null;
      return;
    }
    const effect = game.phase === PHASE.APPLY_EFFECT && game.gain ? ` ${signed(game.gain)} puan.` : '';
    summary.textContent = game.summary + effect;
    // Pusulalar bir kez düşer; telefonlar "hazırım" dedikçe baştan düşmesin.
    if (this.#shownResult !== game.vote.result) {
      this.#shownResult = game.vote.result;
      this.#drawChart(game.vote.result);
    }
  }

  #drawChart({ rows, winnerId }) {
    const { chart } = this.#parts;
    const tallest = Math.max(1, ...rows.map((row) => row.count));
    chart.style.setProperty('--tallest', tallest);
    chart.classList.toggle('is-crowded', rows.length > 8);
    chart.replaceChildren(...rows.map(({ id, label, color, count, voterIds }) => {
      const column = h('li', id === winnerId ? 'is-winner' : '');
      column.style.setProperty('--player', color);
      const pile = h('div', 'oo__pile');
      pile.append(...Array.from({ length: count }, (_, index) => {
        const voter = voterIds && this.game.players.get(voterIds[index]);
        const slip = h('span', 'oo__slip', voter?.name);
        if (voter) slip.style.setProperty('--slip', voter.color);
        slip.style.animationDelay = `${index * 120}ms`;
        return slip;
      }));
      column.append(pile, h('p', 'oo__name', label), h('p', 'oo__votes', `${count} oy`));
      return column;
    }));
  }
}

const STYLE = `
  .oo { --bg: #3b2140; --edge: #8d6a93; --well: #26122b; --panel: #4c2d52; --line: #8d6a93; --mute: #d9c3dc; }
  .oo .party__main { grid-template-rows: auto minmax(0, 1fr) auto auto auto; align-content: center; gap: 1rem; padding-inline: clamp(1rem, 3vw, 2.5rem); }
  .oo[data-phase='CAST_VOTE'] .party__main, .oo[data-phase='MODE_SELECT'] .party__main, .oo[data-phase='GAME_OVER'] .party__main { grid-template-rows: auto; }
  .oo__question { font: 700 clamp(1.3rem, 4vh, 2.5rem)/1.2 var(--display); max-width: 40ch; text-wrap: balance; overflow-wrap: anywhere; }
  .oo[data-phase='CAST_VOTE'] .oo__question { max-width: 20ch; font-size: clamp(1.75rem, min(9vh, 8vw), 6rem); line-height: 1.08; }

  .oo__chart { display: flex; align-items: stretch; gap: clamp(.35rem, 1vw, 1rem); min-height: 12rem; margin: 0; padding: 0; list-style: none; }
  .oo__chart li { flex: 1 1 0; min-width: 0; max-width: 12rem; display: flex; flex-direction: column; text-align: center; }
  /* Pusulalar eldeki yüksekliği paylaşır; çok oy gelince sahne uzayıp düğmeleri aşağı itmesin. */
  .oo__pile { container-type: size; flex: 1; min-height: 0; display: flex; flex-direction: column-reverse; margin: 0 8%; }
  .oo__slip { --tall: min(2.1rem, 100cqh / var(--tallest) - .2rem); flex: none; height: var(--tall); margin-bottom: .2rem; padding: 0 .4rem; border-radius: .15rem; background: var(--slip, var(--paper)); color: var(--ink); font-size: min(.9375rem, var(--tall) * .8); font-weight: 600; line-height: var(--tall); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; animation: oo-drop .45s cubic-bezier(.3, 0, .5, 1) backwards; }
  .oo__slip:nth-child(even) { rotate: .8deg; }
  .oo__slip:nth-child(odd) { rotate: -.6deg; }
  .oo__name { padding: .4rem .3rem; border-radius: .4rem; background: var(--player); color: var(--ink); font-weight: 700; line-height: 1.15; overflow-wrap: anywhere; }
  .oo__votes { padding-top: .2rem; font-weight: 600; }
  .oo__chart li:not(.is-winner) .oo__name { background: var(--well); color: var(--paper); box-shadow: inset 0 0 0 .15rem var(--player); }
  .is-crowded .oo__name, .is-crowded .oo__votes { font-size: .875rem; }
  .oo__summary { font: 700 clamp(1.3rem, 4vh, 2.25rem)/1.2 var(--display); text-wrap: balance; overflow-wrap: anywhere; }

  .oo__modes { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: .6rem; max-width: 72rem; }
  .oo__mode { display: grid; align-content: start; gap: .2rem; padding: .7rem 1rem; border: .15rem solid var(--edge); border-radius: .6rem; background: var(--well); color: var(--paper); text-align: left; cursor: pointer; }
  .oo__mode b { font: 700 1.0625rem/1.25 var(--display); }
  .oo__mode:hover { border-color: var(--paper); }
  .oo__mode[aria-pressed='true'] { border-color: var(--paper); background: var(--paper); color: var(--ink); }
  .oo[data-phase='APPLY_EFFECT'] .oo__mode { padding-block: .45rem; }
  .oo[data-phase='APPLY_EFFECT'] .oo__mode span { display: none; }
  .oo__free { display: flex; align-items: center; gap: 1rem; max-width: 72rem; font-weight: 600; }
  .oo__free input { flex: 1; min-width: 0; padding: .65rem 1rem; border: .15rem solid var(--edge); border-radius: .6rem; background: var(--well); color: var(--paper); font-size: 1.25rem; }
  .oo__free input::placeholder { color: var(--mute); opacity: 1; }
  @media (max-width: 60rem) {
    .oo__modes { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  @media (max-width: 44rem) {
    .oo__chart { overflow-x: auto; }
    .oo__chart li { min-width: 4rem; }
  }
  @keyframes oo-drop { from { translate: 0 -60vh; opacity: 0; } }
`;

export default hostModule(PlayerVoteScreen);
