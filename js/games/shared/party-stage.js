/**
 * Turlu parti oyunlarının ana ekranındaki ortak parçalar: başlık, süre, oyuncu şeridi, düğmeler,
 * hızlı ayarlar, özel kart ekleme ve sıralama. Ortadaki alanı (main) oyun kendisi çizer.
 */
import { SETTINGS_STYLE, button, h, settingsForm } from '../_shared/ui.js';
import { SandTimer } from '../kum-saati/sand-timer.js';
import { hasTurkishVoice } from './narrator.js';

/** Her oyunun hızlı ayar çubuğunda bulunan alanlar. Oyun kendi alanlarını araya ekler. */
export const COMMON_FIELDS = {
  rounds: { key: 'rounds', label: 'Tur sayısı', options: [3, 5, 8, 10, 15, 20].map((value) => [value, String(value)]) },
  seconds: { key: 'seconds', label: 'Oylama süresi', options: [10, 15, 20, 30, 45, 60, 90].map((value) => [value, `${value} saniye`]) },
  sound: [
    { key: 'voice', label: 'Anonslar sesli okunsun' },
    { key: 'tones', label: 'Ses efektleri' },
    { key: 'haptic', label: 'Telefonlar titresin' },
    { key: 'sand', label: 'Kum saati görünsün' },
  ],
};

export class PartyStage {
  main = h('div', 'party__main');
  #game;
  #name;
  #parts;
  #sand;
  #sandEndsAt = null; // Kumun aktığı geri sayım; süreler ara vermeden art arda gelebilir

  /**
   * @param {object} options
   * @param {HTMLElement} options.container
   * @param {import('./party-game.js').PartyGame} options.game
   * @param {string} options.name                Kurulum ekranındaki başlık
   * @param {string} options.className           Oyunun kendi stil sınıfı
   * @param {string} options.style
   * @param {object[]} options.fields            settingsForm alanları
   * @param {(key: string, value: any) => void} options.onSetting
   * @param {() => void} options.onLeave
   * @param {{ deck: object, pools: Array<[string, string, string]> }} options.cards  [havuz, ad, örnek]; boşsa kart eklenmez
   */
  constructor({ container, game, name, className, style, fields, onSetting, onLeave, cards }) {
    this.#game = game;
    this.#name = name;
    const parts = {
      title: h('h1', 'party__title'),
      count: h('p', 'party__count'),
      sand: h('div', 'party__sand'),
      time: h('p', 'party__time'),
      panel: h('div', 'party__panel'),
      roster: h('ul', 'party__roster'),
      note: h('p', 'party__note'),
      start: button('Başlat', 'button', () => game.start()),
      next: button('', 'button', () => game.next()),
      close: button('', 'party__button', () => game.skip()),
      redraw: button('', 'party__button', () => game.redraw()),
      finish: confirmButton('Oyunu bitir', 'Emin misin? Bitir', () => game.finish()),
      setup: button('Kuruluma dön', 'party__button', () => game.backToSetup()),
      leave: button('Lobiye dön', 'party__button', onLeave),
      options: button('Ayarlar', 'party__button', () => {
        parts.panel.hidden = !parts.panel.hidden;
        parts.options.setAttribute('aria-expanded', String(!parts.panel.hidden));
      }),
    };
    this.#parts = parts;
    const voiceWarning = h('p', 'party__warning', 'Bu tarayıcıda Türkçe ses bulunamadı, anonslar yabancı aksanla okunabilir. Microsoft Edge genellikle Türkçe sesle gelir.');
    voiceWarning.hidden = true;
    hasTurkishVoice().then((found) => { voiceWarning.hidden = found; });
    parts.panel.append(settingsForm(fields, game.settings, onSetting), voiceWarning);
    if (cards.pools.length) parts.panel.append(cardForm(cards));

    const head = h('header', 'party__head');
    head.append(parts.title, parts.count, parts.sand, parts.time);
    const controls = h('footer', 'party__controls');
    controls.append(parts.start, parts.next, parts.close, parts.redraw, parts.setup, parts.leave, parts.options, parts.finish, parts.note);
    const root = h('section', `party ${className}`);
    root.append(h('style', '', STYLE + style), head, this.main, parts.panel, parts.roster, controls);
    root.addEventListener('pointerup', () => game.narrator.unlock());
    container.append(root);
    this.root = root;

    const glass = h('div', 'party__glass');
    parts.sand.append(glass);
    this.#sand = new SandTimer({ container: glass, totalTime: 1 });
    game.narrator.unlock(); // Lobideki "Başlat" tıklaması hâlâ geçerli bir kullanıcı etkileşimidir
  }

  destroy() {
    this.#sand.destroy();
    pendingQuestions.forEach(clearTimeout);
    pendingQuestions.clear();
  }

  render() {
    const game = this.#game;
    const parts = this.#parts;
    const { progress } = game; // Telefonlardan oy ya da metin bekleniyorsa dolu

    if (this.root.dataset.phase !== game.phase) {
      // Kurulumda ayarlar ekranın kendisidir; oyun başlayınca panel kapanır.
      if (game.isSetup || parts.options.hidden) {
        parts.panel.hidden = !game.isSetup;
        parts.options.setAttribute('aria-expanded', String(!parts.panel.hidden));
      }
      this.root.dataset.phase = game.phase;
    }
    parts.title.textContent = game.isSetup ? this.#name : game.isOver ? 'Sıralama' : game.roundLabel;
    parts.count.textContent = progress && progress.total > 1 ? `${progress.done}/${progress.total} ${progress.countLabel}` : '';

    parts.start.hidden = !game.isSetup && !game.isOver;
    parts.start.disabled = !game.canStart;
    parts.start.textContent = game.isOver ? 'Yeniden oyna' : 'Başlat';
    parts.next.hidden = !game.isWaitingForNext;
    parts.next.disabled = !game.canAdvance;
    parts.next.textContent = game.nextLabel;
    parts.close.hidden = !progress;
    parts.close.textContent = game.closeLabel;
    parts.redraw.hidden = !progress || !game.canRedraw;
    parts.redraw.textContent = game.redrawLabel;
    parts.finish.hidden = !game.isWaitingForNext || game.isFinalStop;
    parts.setup.hidden = !game.isOver;
    parts.leave.hidden = !game.isOver;
    parts.options.hidden = game.isSetup;

    const missing = game.missingPlayers;
    const needsPlayers = missing > 0 && (game.isSetup || game.isOver || (game.isWaitingForNext && !game.canAdvance));
    parts.note.textContent = needsPlayers ? `${missing} oyuncu daha gerekiyor.`
      : game.isWaitingForNext && game.readyIds.size ? `${game.readyIds.size}/${game.connected.length} oyuncu hazır` : '';

    parts.roster.hidden = game.isSetup || game.isOver; // Kurulumda isimler zaten üst çubukta
    parts.roster.replaceChildren(...[...game.players.values()].map((player) => rosterItem(player, game, progress)));
    this.#syncSand();
    this.showTime(game.secondsLeft);
  }

  showTime(secondsLeft) {
    const text = secondsLeft === null ? '' : String(secondsLeft);
    if (this.#parts.time.textContent !== text) this.#parts.time.textContent = text;
  }

  #syncSand() {
    const { endsAt, secondsLeft, settings } = this.#game;
    this.#parts.sand.hidden = !settings.sand || endsAt === null;
    if (endsAt === this.#sandEndsAt) return;
    this.#sandEndsAt = endsAt;
    this.#sand.reset();
    if (endsAt !== null) this.#sand.start(secondsLeft);
  }
}

/** Oyun sonu listesi. */
export function rankingList(ranking, unit = 'puan') {
  const list = h('ol', 'party__ranking');
  list.classList.toggle('is-long', ranking.length > 8);
  list.style.setProperty('--rows', Math.ceil(ranking.length / 2));
  list.append(...ranking.map(({ rank, player }) => {
    const row = h('li', rank === 1 ? 'is-first' : '');
    row.style.setProperty('--player', player.color);
    row.append(h('span', 'party__rank', String(rank)), h('span', 'party__who', player.name));
    if (player.badges.length) row.append(h('span', 'party__badges', player.badges.join(', ')));
    row.append(h('b', '', `${player.score} ${unit}`));
    return row;
  }));
  return list;
}

function rosterItem(player, game, progress) {
  const item = h('li', 'party__player');
  item.style.setProperty('--player', player.color);
  item.classList.toggle('is-gone', !player.connected);
  const isDone = progress ? progress.has(player.id) : game.isWaitingForNext && game.readyIds.has(player.id);
  item.classList.toggle('is-done', isDone);
  item.append(h('span', '', player.name));
  item.append(h('b', '', String(player.score)));
  const state = !player.connected ? 'Koptu' : isDone ? (progress?.doneLabel ?? 'Hazır') : '';
  if (state) item.append(h('small', '', state));
  return item;
}

/** Ana ekrandan metin ya da JSON olarak kart ekleme. */
function cardForm({ deck, pools }) {
  const box = h('details', 'party__cards');
  const summary = h('summary', '', 'Kendi kartlarını ekle');
  const pool = h('select');
  pool.setAttribute('aria-label', 'Kart türü');
  pool.append(...pools.map(([id, name]) => {
    const option = h('option', '', name);
    option.value = id;
    return option;
  }));
  pool.hidden = pools.length === 1;
  const text = h('textarea');
  text.rows = 4;
  text.setAttribute('aria-label', 'Kartlar, her satıra bir tane');
  const report = h('p', 'party__report');
  report.setAttribute('role', 'status');

  const clear = confirmButton('', 'Emin misin? Sil', () => {
    deck.clearCustom();
    report.textContent = 'Eklediğin bütün kartlar silindi.';
    showCount();
  });
  const showCount = () => {
    clear.hidden = !deck.customCount;
    clear.dataset.label = `Eklediğim ${deck.customCount} kartı sil`;
    clear.textContent = clear.dataset.label;
  };
  const showExample = () => { text.placeholder = pools.find(([id]) => id === pool.value)[2]; };
  const add = button('Kartları ekle', 'party__button', () => {
    const { added, rejected, saved } = deck.add(text.value, pool.value);
    const lines = [added ? `${added} kart eklendi${saved ? '.' : ', ama bu tarayıcıda saklanamadı.'}` : 'Kart eklenmedi.'];
    for (const { text: card, reason } of rejected.slice(0, 3)) lines.push(`"${card}": ${reason}`);
    if (rejected.length > 3) lines.push(`${rejected.length - 3} kart daha eklenemedi.`);
    report.textContent = lines.join('\n');
    if (added && !rejected.length) text.value = '';
    showCount();
  });
  pool.addEventListener('change', showExample);
  showExample();
  showCount();

  const row = h('div', 'party__row');
  row.append(add, clear);
  box.append(summary, pool, text, h('p', 'party__hint', 'Her satıra bir kart yaz ya da JSON yapıştır. Kartlar bu tarayıcıda saklanır.'), row, report);
  return box;
}

const pendingQuestions = new Set();

/** İlk tıklama sorar, 3 saniye içindeki ikincisi uygular. */
function confirmButton(label, question, onConfirm) {
  let timer = null;
  const calm = () => {
    clearTimeout(timer);
    pendingQuestions.delete(timer);
    timer = null;
    node.textContent = node.dataset.label;
  };
  const node = button(label, 'party__button', () => {
    if (timer) {
      calm();
      onConfirm();
    } else {
      node.textContent = question;
      timer = setTimeout(calm, 3000);
      pendingQuestions.add(timer);
    }
  });
  node.dataset.label = label;
  return node;
}

const STYLE = `
  .party { --bg: var(--night); --fg: var(--paper); --edge: var(--line); position: relative; isolation: isolate; min-height: 100%; display: grid; grid-template: auto minmax(0, 1fr) auto auto auto / minmax(0, 1fr); background: var(--bg); color: var(--fg); }
  .party__head, .party__panel, .party__roster, .party__controls { margin-inline: clamp(1rem, 3vw, 2.5rem); }
  .party__head { display: flex; align-items: center; gap: 1.5rem; min-height: 5.5rem; }
  .party__title { font-size: clamp(1.4rem, 3.6vh, 2.25rem); }
  .party__count { margin-right: auto; font-size: 1.25rem; font-weight: 600; }
  .party__sand { position: relative; width: 3.25rem; height: 4rem; border: .2rem solid var(--fg); border-radius: .5rem; overflow: hidden; }
  /* Kum tam ekrana göre çizilir; küçük kutuda taneler iri kalmasın diye büyük çizilip küçültülür. */
  .party__glass { position: absolute; top: 0; left: 0; width: 500%; height: 500%; scale: .2; transform-origin: 0 0; }
  .party__time { min-width: 2ch; font: 700 clamp(2rem, 7vh, 4rem)/1 var(--display); font-variant-numeric: tabular-nums; text-align: right; }
  .party__main { min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr); }

  .party__panel { display: grid; grid-template-columns: minmax(0, 1fr); justify-items: start; gap: .75rem; margin-block: 1rem .25rem; }
  .party__warning { max-width: 52rem; color: var(--butter); font-weight: 600; }
  .party__cards { width: 100%; max-width: 52rem; }
  .party__cards summary { padding: .35rem 0; font-weight: 600; cursor: pointer; }
  .party__cards[open] { display: grid; gap: .6rem; }
  .party__cards select, .party__cards textarea { width: 100%; padding: .6rem .8rem; border: 1px solid var(--edge); border-radius: .5rem; background: var(--well); color: var(--paper); font: inherit; }
  .party__cards textarea { resize: vertical; }
  .party__cards textarea::placeholder { color: var(--mute); opacity: 1; }
  .party__cards select { width: auto; justify-self: start; }
  .party__report { white-space: pre-line; font-weight: 600; overflow-wrap: anywhere; }
  .party__report:empty { display: none; }
  .party__row, .party__controls { display: flex; flex-wrap: wrap; align-items: center; gap: .75rem; }

  .party__roster { display: flex; flex-wrap: wrap; gap: .4rem; margin-block: 1rem 0; padding: 0; list-style: none; }
  .party__player { display: flex; align-items: baseline; gap: .5rem; padding: .25rem .7rem; border-radius: .45rem; box-shadow: inset 0 0 0 .15rem var(--player); background: var(--well); color: var(--paper); font-weight: 600; }
  .party__player b { font: 700 1rem/1 var(--display); }
  .party__player small { font-size: .875rem; font-weight: 400; }
  .party__player.is-done { background: var(--player); color: var(--ink); }
  .party__player.is-gone { opacity: .55; }

  .party__controls { min-height: 3.25rem; margin-block: 1rem 1.25rem; }
  .party__button { padding: .6rem 1.1rem; border: 1px solid var(--edge); border-radius: .6rem; background: transparent; color: var(--fg); font-weight: 600; cursor: pointer; }
  .party__button:hover { background: rgb(255 255 255 / .1); }
  .party .button:disabled { filter: grayscale(1); opacity: .55; cursor: not-allowed; }
  .party__note { font-weight: 600; }

  .party__ranking { align-self: center; display: grid; gap: .5rem; width: min(100% - 2rem, 56rem); margin: 0 auto; padding: 1rem 0; list-style: none; }
  @media (min-width: 60rem) {
    .party__ranking.is-long { grid: repeat(var(--rows), auto) / auto-flow minmax(0, 1fr); gap: .4rem 1rem; width: min(100% - 2rem, 80rem); }
  }
  .party__ranking li { display: flex; flex-wrap: wrap; align-items: baseline; gap: .1rem 1rem; padding: .45rem 1rem; border-left: .6rem solid var(--player); border-radius: .5rem; background: var(--well); color: var(--paper); font-size: clamp(1rem, 2.4vh, 1.35rem); }
  .party__ranking li.is-first { background: var(--player); color: var(--ink); font-size: clamp(1.3rem, 3.6vh, 2.1rem); }
  .party__rank { min-width: 1.6ch; font: 700 1em/1 var(--display); }
  .party__who { font-weight: 700; }
  .party__badges { flex: 1 1 12rem; min-width: 0; font-size: .8em; }
  .party__ranking b { margin-left: auto; font: 700 1em/1 var(--display); }
  ${SETTINGS_STYLE}
  .party .settings { width: 100%; background: var(--well); color: var(--paper); }
  .party .settings__row select { border-color: var(--edge); background: var(--panel); }
`;
