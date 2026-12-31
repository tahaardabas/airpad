/** Bomba Kimde?, ana ekran: tutanın renginde halkası olan bomba, üstünde kategori. */
import { h } from '../_shared/ui.js';
import { POOL } from '../shared/deck-tr.js';
import { PartyScreen, hostModule } from '../shared/party-screen.js';
import { COMMON_FIELDS, rankingList } from '../shared/party-stage.js';
import { BombGame, FUSE, PHASE } from './game.js';
import manifest from './manifest.js';

const FUSE_NAMES = { short: 'Kısa', normal: 'Orta', long: 'Uzun' };

const FIELDS = [
  { key: 'lives', label: 'Patlayınca', options: [[0, '1 puan kaybetsin'], [2, '2 canla oynansın'], [3, '3 canla oynansın'], [5, '5 canla oynansın']] },
  { ...COMMON_FIELDS.rounds, label: 'Tur sayısı (canla oynarken geçersiz)' },
  { key: 'fuse', label: 'Fitil', options: Object.entries(FUSE).map(([key, [min, max]]) => [key, `${FUSE_NAMES[key]} (${min}-${max} saniye)`]) },
  { key: 'order', label: 'Bomba kime geçsin', options: [['ring', 'Sıradakine'], ['random', 'Rastgele birine']] },
  { key: 'categoryBy', label: 'Kategori', options: [['vote', 'Üçü arasından oylansın'], ['random', 'Rastgele gelsin']] },
  { ...COMMON_FIELDS.seconds, label: 'Kategori oylaması' },
  { key: 'showFuse', label: 'Kalan süre görünsün' },
  ...COMMON_FIELDS.sound,
];

class BombScreen extends PartyScreen {
  #parts = {
    title: h('p', 'bk__title'),
    text: h('p', 'bk__text'),
    choices: h('ul', 'bk__choices'),
    scene: h('div', 'bk__scene'),
    bomb: h('div', 'bk__bomb'),
    name: h('span', 'bk__name'),
  };

  constructor(api) {
    super(api, {
      Game: BombGame,
      manifest,
      className: 'bk',
      style: STYLE,
      fields: FIELDS,
      pools: [[POOL.CATEGORIES, 'Kategori', 'Pizza malzemeleri\nUzaktan kumandalı şeyler']],
    });
    const { title, scene, bomb, name } = this.#parts;
    title.setAttribute('role', 'status');
    bomb.append(h('i', 'bk__fuse'), name);
    scene.append(bomb);
    this.game.onTick = () => bomb.animate([{ scale: 1.07 }, { scale: 1 }], { duration: 160, easing: 'ease-out' });
  }

  render() {
    const { game, stage: { main } } = this;
    if (game.isOver) {
      main.replaceChildren(rankingList(game.ranking, game.hasLives ? 'can' : 'puan'));
      return;
    }
    const { title, text, choices, scene, name } = this.#parts;
    const isExploded = game.phase === PHASE.EXPLODE;
    const holder = game.players.get(game.activeId);
    [title.textContent, text.textContent] = this.#headline(holder);
    choices.hidden = !game.vote;
    choices.replaceChildren(...(game.vote?.publicView().options ?? []).map(({ label }) => h('li', '', label)));
    scene.hidden = game.isSetup || Boolean(game.vote);
    scene.classList.toggle('is-exploded', isExploded);
    scene.style.setProperty('--player', holder?.color ?? 'var(--paper)');
    name.textContent = isExploded ? 'Bum!' : holder?.name ?? '?';
    if (main.firstElementChild !== title) main.replaceChildren(title, choices, scene, text);
  }

  #headline(holder) {
    const { game } = this;
    switch (game.phase) {
      case PHASE.SETUP: return ['Kategoriden bir şey söyle, bombayı devret.', ''];
      case PHASE.CATEGORY_PICK: return game.category ? [game.category, `Bomba ${holder.name} ile başlıyor.`] : ['Hangi kategori oynansın?', ''];
      case PHASE.HOT_POTATO: return [game.category, 'Cevabını söyle, telefonundan devret.'];
      default: return [game.summary, `Kategori: ${game.category}`];
    }
  }
}

const STYLE = `
  .bk { --bg: #8c1c13; --edge: #d98b80; --well: #4f0d08; --panel: #6b140d; --line: #d98b80; --mute: #f3c9c3; }
  .bk .party__main { grid-template-rows: auto auto minmax(0, 1fr) auto; justify-items: center; align-content: center; gap: .75rem; padding-inline: clamp(1rem, 3vw, 2.5rem); text-align: center; }
  .bk .party__main p:empty { display: none; }
  .bk .party__main:has(.party__ranking) { grid-template-rows: minmax(0, 1fr); text-align: left; }
  .bk__title { max-width: 24ch; font: 700 clamp(1.6rem, min(8vh, 7.5vw), 5rem)/1.1 var(--display); text-wrap: balance; overflow-wrap: anywhere; }
  .bk[data-phase='SETUP'] .bk__title { font-size: clamp(1.4rem, min(5.5vh, 6vw), 3.25rem); }
  .bk[data-phase='EXPLODE'] .bk__title { font-size: clamp(1.4rem, min(5.5vh, 6vw), 3.25rem); }
  .bk__text { font-size: clamp(1.1rem, 3vh, 1.5rem); font-weight: 600; }

  .bk__choices { align-self: center; grid-row: 3; display: grid; grid-template-columns: repeat(auto-fit, minmax(min(16rem, 100%), 1fr)); gap: 1rem; width: 100%; margin: 0; padding: 0; list-style: none; }
  .bk__choices li { display: grid; place-content: center; min-height: clamp(5rem, 24vh, 13rem); padding: 1rem; border-radius: 1rem; background: var(--ink); font: 700 clamp(1.25rem, 4vh, 2.25rem)/1.15 var(--display); overflow-wrap: anywhere; }

  .bk__scene { grid-row: 3; align-self: stretch; width: 100%; min-height: 14rem; display: grid; place-items: center; container-type: size; }
  .bk__bomb { position: relative; width: min(78cqh, 60cqw, 30rem); aspect-ratio: 1; margin-top: 12cqh; display: grid; place-content: center; padding: 1rem; border: clamp(.5rem, 2.4cqh, 1rem) solid var(--player); border-radius: 50%; background: radial-gradient(circle at 32% 28%, #3b4a4d 0 6%, var(--ink) 7%); }
  .bk__name { font: 700 clamp(1.25rem, 9cqh, 3.5rem)/1.05 var(--display); overflow-wrap: anywhere; }
  .bk__fuse { position: absolute; left: 60%; bottom: 97%; width: 1rem; height: 15cqh; border-radius: .5rem; background: #d8c3a5; rotate: 24deg; transform-origin: 50% 100%; }
  .bk__fuse::before { content: ''; position: absolute; left: 50%; bottom: 100%; width: 9cqh; aspect-ratio: 1; translate: -50% 45%; background: var(--butter); clip-path: polygon(50% 0, 61% 32%, 98% 21%, 74% 50%, 98% 79%, 61% 68%, 50% 100%, 39% 68%, 2% 79%, 26% 50%, 2% 21%, 39% 32%); }
  .bk[data-phase='HOT_POTATO'] .bk__fuse::before { animation: bk-spark .4s steps(2) infinite; }
  @keyframes bk-spark { to { rotate: 45deg; scale: .75; } }

  .is-exploded .bk__bomb { width: min(100cqh, 90cqw, 40rem); margin-top: 0; border: 0; border-radius: 0; background: var(--butter); color: var(--ink); clip-path: polygon(50% 0, 59% 22%, 78% 5%, 76% 28%, 100% 25%, 82% 44%, 100% 60%, 78% 62%, 85% 88%, 63% 74%, 52% 100%, 42% 75%, 20% 92%, 24% 66%, 0 68%, 18% 48%, 2% 30%, 25% 30%, 20% 6%, 41% 22%); animation: bk-burst .35s ease-out; }
  .is-exploded .bk__fuse { display: none; }
  @keyframes bk-burst { from { scale: .3; } }
  @media (prefers-reduced-motion: reduce) { .bk .bk__fuse::before, .is-exploded .bk__bomb { animation: none; } }
`;

export default hostModule(BombScreen);
