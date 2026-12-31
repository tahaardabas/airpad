/**
 * Geliştirici test ekranı. Diğer oyunlarla aynı eklenti sözleşmesini kullanır;
 * burada çalışan her şey gerçek bir oyunda da çalışır.
 */
import { MSG } from '../../core/protocol.js';

const LAYOUTS = [
  { label: 'D-pad ve A/B', config: { type: 'dpad-actions' } },
  { label: 'Sol/sağ ve 1 tuş', config: { type: 'left-right-action' } },
  {
    label: 'Sol/sağ ve 2 tuş',
    config: {
      type: 'left-right-action',
      actions: [{ control: 'jump', label: 'Zıpla' }, { control: 'fire', label: 'Ateş' }],
    },
  },
  { label: 'Tek buton', config: { type: 'buzzer' } },
  { label: 'Bekleme', config: { type: 'waiting', message: 'Test: bekleme ekranı.' } },
];

const LOG_LIMIT = 80;

const STYLE = `
  .monitor { height: 100%; display: grid; grid-template: auto 1fr / 1fr minmax(16rem, 24rem); gap: 1.25rem; padding: 1.25rem clamp(1rem, 3vw, 2.5rem); }
  .monitor__tools { grid-column: 1 / -1; display: flex; flex-wrap: wrap; gap: .5rem 2rem; }
  .monitor__group { display: flex; flex-wrap: wrap; gap: .5rem; align-items: center; }
  .monitor__group > span { color: var(--mute); }
  .monitor button[aria-pressed='true'] { background: var(--butter); color: var(--ink); border-color: var(--butter); }
  .monitor__players { display: grid; grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr)); gap: 1rem; align-content: start; overflow: auto; }
  .monitor__player { background: var(--panel); border-top: .5rem solid var(--player); border-radius: .5rem; padding: 1rem; display: grid; gap: .75rem; align-content: start; }
  .monitor__player.is-gone { opacity: .5; }
  .monitor__player h3 { margin: 0; font-size: 1.25rem; overflow-wrap: anywhere; }
  .monitor__player p { margin: 0; color: var(--mute); font-variant-numeric: tabular-nums; }
  .monitor__controls { display: flex; flex-wrap: wrap; gap: .5rem; min-height: 2.5rem; }
  .monitor__control { padding: .35rem .7rem; border-radius: .4rem; background: var(--night); color: var(--mute); }
  .monitor__control.is-on { background: var(--player); color: var(--ink); font-weight: 700; }
  .monitor__log { margin: 0; padding: 1rem; list-style: none; background: var(--panel); border-radius: .5rem; overflow: auto; font-variant-numeric: tabular-nums; }
  .monitor__log li { display: grid; grid-template-columns: 7.5rem 1fr auto; gap: .75rem; padding: .2rem 0; }
  .monitor__log time { color: var(--mute); }
  .monitor__log b { color: var(--player); font-weight: 600; overflow-wrap: anywhere; }
  .monitor__empty { color: var(--mute); }
  @media (max-width: 50rem) { .monitor { grid-template: auto auto 16rem / 1fr; height: auto; } }
`;

let state = null;

export default {
  init({ container, players, sendToPlayer, broadcast }) {
    const root = node('div', 'monitor');
    const tools = node('div', 'monitor__tools');
    const cards = node('div', 'monitor__players');
    const log = node('ol', 'monitor__log');
    log.append(node('li', 'monitor__empty', 'Telefonda bir tuşa basın.'));
    root.append(node('style', '', STYLE), tools, cards, log);
    container.append(root);

    state = { cards, log, players: new Map(), sendToPlayer };

    const layoutButtons = LAYOUTS.map(({ label, config }, index) => {
      const button = toolButton(label, () => {
        broadcast({ type: MSG.GAME_START, layoutConfig: config });
        layoutButtons.forEach((other) => other.setAttribute('aria-pressed', String(other === button)));
      });
      button.setAttribute('aria-pressed', String(index === 0));
      return button;
    });
    tools.append(
      group('Kumanda düzeni', layoutButtons),
      group('Telefona gönder', [
        toolButton('Titreşim', () => broadcast({ type: MSG.HAPTIC, pattern: [80, 60, 80] })),
        toolButton('Puan +1', () => {
          for (const [id, player] of state.players) {
            player.score += 1;
            sendScore(id, player.score);
          }
        }),
      ]),
    );
    players.forEach(addPlayer);
  },

  onPlayerInput(playerId, control, value) {
    const player = state.players.get(playerId);
    if (!player) return;

    player.packets += 1;
    player.count.textContent = `${player.packets} paket`;

    let chip = player.controls.get(control);
    if (!chip) {
      chip = node('span', 'monitor__control');
      player.controls.set(control, chip);
      player.controlList.append(chip);
    }
    const isButton = typeof value === 'boolean';
    chip.textContent = isButton ? control : `${control}: ${JSON.stringify(value)}`;
    chip.classList.toggle('is-on', value !== false);

    writeLog(player, control, isButton ? (value ? 'bastı' : 'bıraktı') : JSON.stringify(value));
  },

  onPlayerJoin(player) {
    addPlayer(player);
    const known = state.players.get(player.id);
    if (known.score) sendScore(player.id, known.score); // Yenilenen telefon puanını unutmuştur.
    writeLog(known, 'bağlantı', 'geldi');
  },

  onPlayerLeave(playerId) {
    const player = state.players.get(playerId);
    if (!player) return;
    player.card.classList.add('is-gone');
    player.count.textContent = 'Bağlantı koptu';
    writeLog(player, 'bağlantı', 'koptu');
  },

  destroy() {
    state = null;
  },
};

function sendScore(playerId, score) {
  state.sendToPlayer(playerId, { type: MSG.PLAYER_HUD, score, status: 'Test', message: `Puanın ${score} oldu` });
}

function addPlayer({ id, name, color }) {
  let player = state.players.get(id);
  if (!player) {
    const card = node('article', 'monitor__player');
    const title = node('h3', '');
    const count = node('p', '');
    const controlList = node('div', 'monitor__controls');
    card.append(title, controlList, count);
    state.cards.append(card);
    player = { card, title, count, controlList, controls: new Map(), packets: 0, score: 0 };
    state.players.set(id, player);
  }
  player.name = name;
  player.color = color;
  player.title.textContent = name;
  player.card.style.setProperty('--player', color);
  player.card.classList.remove('is-gone');
  player.count.textContent = `${player.packets} paket`;
}

function writeLog(player, control, text) {
  const { log } = state;
  log.querySelector('.monitor__empty')?.remove();
  const row = node('li', '');
  row.style.setProperty('--player', player.color);
  const now = new Date();
  const time = node('time', '', `${now.toLocaleTimeString('tr-TR')}.${String(now.getMilliseconds()).padStart(3, '0')}`);
  row.append(time, node('b', '', player.name), node('span', '', `${control} ${text}`));
  log.prepend(row);
  while (log.childElementCount > LOG_LIMIT) log.lastElementChild.remove();
}

function group(title, buttons) {
  const box = node('div', 'monitor__group');
  box.append(node('span', '', title), ...buttons);
  return box;
}

function toolButton(label, onClick) {
  const button = node('button', 'button button--quiet', label);
  button.type = 'button';
  button.addEventListener('click', onClick);
  return button;
}

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}
