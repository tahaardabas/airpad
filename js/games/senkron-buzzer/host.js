/** Senkron Buzzer, ana ekran: büyük kural, bütün alanı kaplayan işaret, sonunda ölçekli tepki süreleri. */
import { h } from '../_shared/ui.js';
import { PartyScreen, hostModule } from '../shared/party-screen.js';
import { COMMON_FIELDS, rankingList } from '../shared/party-stage.js';
import { BuzzerGame, PHASE } from './game.js';
import manifest from './manifest.js';
import { upper } from './rules.js';

const FIELDS = [
  COMMON_FIELDS.rounds,
  { key: 'traps', label: 'En fazla tuzak', options: [[0, 'Tuzak olmasın'], [2, '2'], [4, '4'], [6, '6']] },
  { key: 'pace', label: 'İşaretlerin hızı', options: [['slow', 'Yavaş'], ['normal', 'Orta'], ['fast', 'Hızlı']] },
  { key: 'penalty', label: 'Tuzağa basan', options: [['point', '1 puan kaybetsin'], ['round', 'Yalnızca turu kaybetsin']] },
  { key: 'reversed', label: 'Ters komutlar da çıksın' },
  { key: 'voice', label: 'Kurallar sesli okunsun' },
  { key: 'tones', label: 'Ses efektleri' },
  { key: 'haptic', label: 'Telefonlar titresin' },
];

class BuzzerScreen extends PartyScreen {
  #parts = {
    rule: h('p', 'sb__rule'),
    signal: h('div', 'sb__signal'),
    word: h('b'),
    results: h('ol', 'sb__results'),
  };

  constructor(api) {
    super(api, { Game: BuzzerGame, manifest, className: 'sb', style: STYLE, fields: FIELDS, pools: [] });
    this.#parts.rule.setAttribute('role', 'status');
    this.#parts.signal.append(this.#parts.word);
  }

  render() {
    const { game, stage: { main } } = this;
    if (game.isOver) {
      main.replaceChildren(rankingList(game.ranking));
      return;
    }
    const { rule, signal, word, results } = this.#parts;
    const isJudged = game.phase === PHASE.JUDGE;
    const isOpen = game.phase === PHASE.WINDOW;
    rule.textContent = game.isSetup ? 'Kurala uyan işaret çıkınca ilk sen bas.' : isJudged ? game.summary : game.ruleText;
    signal.hidden = !isOpen;
    signal.style.setProperty('--signal', game.signal?.color.value ?? 'transparent');
    signal.classList.toggle('is-blank', !game.signal);
    word.textContent = game.signal ? upper(game.signal.word.name) : 'Hazır ol';
    results.hidden = !isJudged;
    if (isJudged) this.#drawResults(results);
    if (main.firstElementChild !== rule) main.replaceChildren(rule, signal, results);
  }

  #drawResults(list) {
    const { results, winners } = this.game;
    const slowest = Math.max(...results.map(({ ms }) => ms ?? 0));
    list.classList.toggle('is-long', results.length > 8);
    list.style.setProperty('--rows', Math.ceil(results.length / 2));
    list.replaceChildren(...results.map(({ player, ms, isFoul, isEarly }) => {
      const row = h('li', winners.includes(player) ? 'is-winner' : '');
      row.style.setProperty('--player', player.color);
      const bar = h('span', 'sb__bar');
      bar.style.setProperty('--length', ms === null ? 0 : ms / slowest);
      row.append(h('span', 'sb__name', player.name), bar, h('b', '', isEarly ? 'Erken' : isFoul ? 'Tuzak' : ms === null ? 'Basmadı' : `${ms} ms`));
      return row;
    }));
  }
}

const STYLE = `
  .sb { --bg: #20222a; --edge: #7b8194; --well: #14151b; --panel: #30333f; --line: #7b8194; --mute: #c3c7d4; }
  .sb .party__main { grid-template-rows: auto minmax(0, 1fr); align-items: center; gap: clamp(.75rem, 2vh, 1.5rem); padding-inline: clamp(1rem, 3vw, 2.5rem); }
  .sb .party__main:has(.party__ranking) { grid-template-rows: minmax(0, 1fr); }
  .sb__rule { max-width: 26ch; font: 700 clamp(1.6rem, min(10vh, 7.5vw), 6rem)/1.1 var(--display); text-wrap: balance; overflow-wrap: anywhere; }
  .sb[data-phase='SETUP'] .party__main, .sb[data-phase='RULE_CUE'] .party__main { grid-template-rows: minmax(0, 1fr); }
  .sb[data-phase='WINDOW'] .sb__rule { max-width: none; font-size: clamp(1.1rem, min(3.6vh, 4vw), 2rem); }
  .sb[data-phase='JUDGE'] .sb__rule { max-width: none; font-size: clamp(1.4rem, min(5.5vh, 6vw), 3.25rem); }

  /* Geçiş yok: renk aynı anda değişmeli, yoksa tepki süresi ekrana göre değişirdi. */
  .sb__signal { height: 100%; min-height: 16rem; display: grid; place-content: center; border-radius: 1rem; background: var(--signal); container-type: size; }
  .sb__signal b { padding: .08em .3em; border-radius: .15em; background: var(--ink); color: #fff; font: 700 min(30cqh, 13cqw)/1.15 var(--display); }
  .sb__signal.is-blank { box-shadow: inset 0 0 0 .25rem var(--edge); }
  .sb__signal.is-blank b { background: none; color: var(--mute); font-size: min(14cqh, 8cqw); }

  .sb__results { align-self: start; display: grid; gap: .4rem 2rem; margin: 0; padding: 0; list-style: none; }
  .sb__results li { display: grid; grid-template-columns: minmax(0, 11rem) minmax(0, 1fr) 5.8em; align-items: center; gap: .75rem; font-size: clamp(1rem, 2.6vh, 1.35rem); }
  .sb__name { font-weight: 700; overflow-wrap: anywhere; }
  .sb__bar { height: clamp(1.1rem, 3.6vh, 2rem); border-radius: .25rem; background: linear-gradient(var(--player), var(--player)) left / calc(var(--length) * 100%) 100% no-repeat, var(--well); }
  .sb__results b { font: 700 1em/1 var(--display); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .sb__results li.is-winner b { color: var(--butter); }
  @media (min-width: 60rem) { .sb__results.is-long { grid: repeat(var(--rows), auto) / auto-flow minmax(0, 1fr); } }
  @media (max-width: 40rem) { .sb__results li { grid-template-columns: minmax(0, 6.5rem) minmax(0, 1fr) 5.8em; font-size: 1rem; } }
`;

export default hostModule(BuzzerScreen);
