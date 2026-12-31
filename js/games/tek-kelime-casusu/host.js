/** Tek Kelime Casusu, ana ekran: her oyuncuya bir dosya çekmecesi, her ipucu çekmeceye yapışan bir etiket. */
import { h } from '../_shared/ui.js';
import { POOL } from '../shared/deck-tr.js';
import { PartyScreen, hostModule } from '../shared/party-screen.js';
import { COMMON_FIELDS, rankingList } from '../shared/party-stage.js';
import { TIE_RULE } from '../shared/voting-engine.js';
import { CLUE_MODE, PHASE, SpyGame } from './game.js';
import manifest from './manifest.js';

const FIELDS = [
  COMMON_FIELDS.rounds,
  { key: 'spies', label: 'Casus sayısı', options: [[1, '1'], [2, '2 (en az 5 kişi)'], [3, '3 (en az 7 kişi)']] },
  { key: 'laps', label: 'Kişi başına ipucu', options: [1, 2, 3].map((value) => [value, String(value)]) },
  { key: 'clueMode', label: 'İpucu nasıl verilsin', options: [[CLUE_MODE.WRITE, 'Telefona yazılsın'], [CLUE_MODE.SPEAK, 'Sesli söylensin']] },
  { key: 'clueSeconds', label: 'İpucu süresi', options: [15, 20, 30, 45, 60].map((value) => [value, `${value} saniye`]) },
  { ...COMMON_FIELDS.seconds, label: 'Tartışma ve oylama süresi', options: [30, 45, 60, 90, 120, 180].map((value) => [value, `${value} saniye`]) },
  { key: 'tieRule', label: 'Oylar eşitse', options: [[TIE_RULE.REVOTE, 'Yeniden oylansın'], [TIE_RULE.NONE, 'Casus kaçsın']] },
  { key: 'spyKnows', label: 'Casus, casus olduğunu bilsin' },
  { key: 'holdToShow', label: 'Kelime basılı tutunca görünsün' },
  { key: 'anonymous', label: 'Kimin kime oy verdiği gizli kalsın' },
  ...COMMON_FIELDS.sound,
];

class SpyScreen extends PartyScreen {
  #parts = {
    title: h('p', 'ck__title'),
    text: h('p', 'ck__text'),
    words: h('p', 'ck__words'),
    cabinet: h('ul', 'ck__cabinet'),
  };

  constructor(api) {
    super(api, {
      Game: SpyGame,
      manifest,
      className: 'ck',
      style: STYLE,
      fields: FIELDS,
      pools: [[POOL.WORDS, 'Kelime çifti', 'Zeplin | Planör\nBalkon | Teras']],
    });
    this.#parts.title.setAttribute('role', 'status');
  }

  render() {
    const { game, stage: { main } } = this;
    if (game.isOver) {
      main.replaceChildren(rankingList(game.ranking));
      return;
    }
    const { title, text, words, cabinet } = this.#parts;
    const isRevealed = game.phase === PHASE.REVEAL;
    [title.textContent, text.textContent] = this.#headline();
    words.replaceChildren(...(isRevealed ? ['Çoğunluğun kelimesi ', tape(game.words.common), ', casusunki ', tape(game.words.spy)] : []));
    cabinet.hidden = game.isSetup;
    cabinet.style.setProperty('--columns', columnCount(game.cast.size));
    cabinet.classList.toggle('is-crowded', this.#isCrowded);
    cabinet.replaceChildren(...(game.isSetup ? [] : [...game.cast.keys()].map((id) => this.#drawer(id, isRevealed))));
    if (main.firstElementChild !== title) main.replaceChildren(title, text, words, cabinet);
  }

  get #isCrowded() { return this.game.cast.size > 10; }

  #headline() {
    const { game } = this;
    switch (game.phase) {
      case PHASE.SETUP: return ['Bir kelime herkesin, biri casusun.', ''];
      case PHASE.WORD_DEAL: return ['Telefonundaki kelimeye bak', 'Kimseye gösterme. Seninki casusun kelimesi olabilir.'];
      case PHASE.TURN_CLUES: return [
        `Sıra: ${game.players.get(game.activeId)?.name ?? ''}`,
        game.settings.laps > 1 ? `${game.lap}. ipucu turu, toplam ${game.settings.laps}` : 'Kelimeni anlatan tek bir kelime',
      ];
      case PHASE.VOTE: return ['Casus kim?', 'Tartışın, sonra telefondan oy verin.'];
      default: return [game.summary, ''];
    }
  }

  #drawer(id, isRevealed) {
    const { game } = this;
    const player = game.players.get(id);
    const { isSpy, clues } = game.cast.get(id);
    const drawer = h('li', 'ck__drawer');
    drawer.style.setProperty('--player', player.color);
    drawer.classList.toggle('is-active', game.phase === PHASE.TURN_CLUES && game.activeId === id);
    drawer.classList.toggle('is-gone', !player.connected);
    const name = h('p', 'ck__name');
    name.append(h('span', '', player.name));
    drawer.append(name);
    const tapes = h('p', 'ck__tapes');
    tapes.append(...clues.map((clue) => (clue ? tape(clue) : h('span', 'ck__pass', clue === null ? 'Pas' : 'Söyledi'))));
    drawer.append(tapes);
    if (isRevealed) {
      drawer.classList.toggle('is-spy', isSpy); // Sonuç açılmadan sayfaya hiç yazılmaz
      if (isSpy) name.append(h('b', 'ck__stamp', 'Casus'));
      const row = game.vote.result.rows.find((entry) => entry.id === id);
      if (row?.count) drawer.append(this.#votes(row));
    }
    return drawer;
  }

  /** Kalabalıkta adlar sığmaz; oy verenler, altta adlarıyla duran renkleriyle gösterilir. */
  #votes({ count, voterIds }) {
    const voters = (voterIds ?? []).map((id) => this.game.players.get(id));
    const names = voters.map((voter) => voter.name).join(', ');
    if (!names || !this.#isCrowded) return h('p', 'ck__votes', names ? `${count} oy: ${names}` : `${count} oy`);
    const line = h('p', 'ck__votes', `${count} oy`);
    line.title = names;
    line.append(...voters.map((voter) => {
      const dot = h('i');
      dot.style.background = voter.color;
      return dot;
    }));
    return line;
  }
}

/** Son sırada tek çekmece kalmasın diye satırlar olabildiğince eşit dolar. */
function columnCount(size) {
  const rows = size <= 5 ? 1 : size <= 10 ? 2 : 3;
  return Math.max(1, Math.ceil(size / rows));
}

/** Kabartma etiket şeridi. Büyük harfe Türkçe kuralla çevrilir (i -> İ). */
function tape(text) {
  return h('span', 'ck__tape', text.toLocaleUpperCase('tr'));
}

const STYLE = `
  .ck { --bg: #44524a; --edge: #8b9a90; --well: #28322d; --panel: #36423b; --line: #8b9a90; --mute: #c5cfc8; }
  .ck .party__main { align-content: center; gap: .75rem; padding-inline: clamp(1rem, 3vw, 2.5rem); }
  .ck .party__main p:empty { display: none; }
  .ck__title { font: 700 clamp(1.5rem, min(6.5vh, 7vw), 4rem)/1.12 var(--display); text-wrap: balance; overflow-wrap: anywhere; }
  .ck[data-phase='REVEAL'] .ck__title { font-size: clamp(1.4rem, min(5vh, 6vw), 3rem); }
  .ck__text, .ck__words { font-size: clamp(1.1rem, 3vh, 1.5rem); font-weight: 600; }
  .ck__words { line-height: 2; }

  .ck__tape { display: inline-block; max-width: 100%; padding: .1rem .6rem; border-radius: .12rem; background: var(--player, var(--paper)); color: var(--ink); box-shadow: 0 .1rem 0 rgb(0 0 0 / .35); font: 800 1.125rem/1.5 var(--text); letter-spacing: .09em; overflow-wrap: anywhere; }

  .ck__cabinet { display: grid; grid-template-columns: repeat(var(--columns), minmax(0, 1fr)); gap: .5rem; margin: 0; padding: 0; list-style: none; }
  .ck__drawer { display: grid; align-content: start; gap: .4rem; min-height: 6.25rem; padding: .7rem 1rem; border-radius: .3rem; background: #5a6a60; box-shadow: inset 0 .1rem 0 #75877b, 0 .25rem 0 #2c3731; transition: translate .25s, background-color .25s; }
  .ck__name { display: flex; align-items: center; gap: .5rem; font-weight: 700; font-size: 1.125rem; line-height: 1.2; }
  .ck__name::before { content: ''; flex: none; width: .7rem; height: .7rem; border-radius: 50%; background: var(--player); }
  .ck__name span { min-width: 0; overflow-wrap: anywhere; }
  .ck__tapes { display: flex; flex-wrap: wrap; gap: .35rem .5rem; min-height: 1.8rem; }
  .ck__pass { font-weight: 600; line-height: 1.8; }
  .ck__votes { font-size: 1rem; font-weight: 600; line-height: 1.25; }
  .ck__drawer.is-active { translate: 0 .25rem; background: #6d8074; box-shadow: inset 0 0 0 .2rem var(--player); }
  .ck__drawer.is-spy { background: var(--ink); box-shadow: inset 0 0 0 .2rem var(--player); }
  .ck__drawer.is-gone { opacity: .6; }
  .ck__stamp { flex: none; margin: -.2rem 0 -.2rem auto; padding: 0 .5rem; border: .15rem solid var(--alarm); border-radius: .25rem; color: var(--alarm); rotate: 4deg; font: 700 .9375rem/1.6 var(--display); }
  .ck:has(.is-crowded) .party__main { gap: .4rem; }
  .ck:has(.is-crowded) .ck__title { font-size: clamp(1.4rem, min(4.5vh, 6vw), 3rem); }
  .ck:has(.is-crowded) .party__roster small { display: none; } /* Dolu renk zaten "oy verdi" demek */
  .ck__cabinet.is-crowded { gap: .4rem; }
  .is-crowded .ck__drawer { gap: .2rem; min-height: 4.75rem; padding: .35rem .6rem .45rem; }
  .is-crowded .ck__tapes { gap: .25rem; min-height: 1.5rem; }
  .is-crowded .ck__tape { padding: 0 .35rem; font-size: 1rem; letter-spacing: .03em; }
  .is-crowded .ck__votes { font-size: .9375rem; line-height: 1.15; }
  .ck__votes i { display: inline-block; width: .6rem; height: .6rem; margin-left: .2rem; border-radius: 50%; }
  @media (max-width: 60rem) { .ck__cabinet { grid-template-columns: repeat(auto-fit, minmax(min(13.5rem, 100%), 1fr)); } }
`;

export default hostModule(SpyScreen);
