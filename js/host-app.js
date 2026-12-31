/** host.html kontrolcüsü: lobi görünümü, oyun seçimi ve sahne geçişleri. */
import { GameSession, loadCatalog } from './core/game-loader.js';
import { HOST_STATUS, HostNetwork } from './core/network-host.js';
import { MAX_PLAYERS } from './core/protocol.js';
import { allowSleep, keepAwake } from './core/wake-lock.js';

const $ = (id) => document.getElementById(id);

const STATUS_TEXT = {
  [HOST_STATUS.CONNECTING]: 'Oda açılıyor',
  [HOST_STATUS.ONLINE]: 'Oda açık',
  [HOST_STATUS.RECONNECTING]: 'Yeniden bağlanıyor',
  [HOST_STATUS.FAILED]: 'Oda açılamadı',
};

const NOTICES = {
  library: 'Bağlantı kitaplığı yüklenemedi. İnternet bağlantısını ve reklam engelleyiciyi kontrol edip sayfayı yenileyin.',
  browser: 'Bu tarayıcı WebRTC desteklemiyor. Güncel bir Chrome, Edge, Firefox ya da Safari ile açın.',
  network: 'Eşleşme sunucusuna ulaşılamıyor. İnternet bağlantısını kontrol edin; oda kendiliğinden yeniden denenecek.',
  signalLost: 'Eşleşme sunucusuyla bağlantı koptu. İçerideki oyuncular devam edebilir, yeni telefonlar bağlantı dönünce katılabilir.',
  localhost: 'Bu adres yalnızca bu bilgisayarda açılır. Telefonla katılmak için sayfayı yayındaki adresinden ya da bilgisayarın yerel ağ adresinden açın.',
};

let catalog = null;
let session = null;
let shownRoom = null;
let connectionNotice = null; // Oyun hatası gösterildikten sonra geri dönülecek uyarı

const network = new HostNetwork({
  onStatus: showStatus,
  onPlayersChanged: renderPlayers,
  onPlayerJoin: (player) => session?.handleJoin(player),
  onPlayerLeave: (playerId) => session?.handleLeave(playerId),
  onPlayerRemoved: (playerId) => session?.handleRemoved(playerId),
  onInput: (playerId, control, value) => session?.handleInput(playerId, control, value),
});

// --- Bağlantı durumu ve davet ----------------------------------------------

function showStatus(status, { roomCode, reason }) {
  $('link-status').dataset.state = status;
  $('link-status').textContent = STATUS_TEXT[status];

  if (status === HOST_STATUS.RECONNECTING) connectionNotice = NOTICES.signalLost;
  else if (reason) connectionNotice = NOTICES[reason];
  else if (status === HOST_STATUS.ONLINE) connectionNotice = isLocalOnly() ? NOTICES.localhost : null;
  showNotice(connectionNotice);

  if (roomCode && roomCode !== shownRoom) showInvite(roomCode);
}

function showNotice(text) {
  $('notice').textContent = text ?? '';
  $('notice').hidden = !text;
  $('notice').classList.toggle('notice--lobby', text === NOTICES.localhost);
}

function isLocalOnly() {
  return ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
}

function showInvite(roomCode) {
  shownRoom = roomCode;
  const joinUrl = new URL(`controller.html?room=${roomCode}`, location.href);
  const homeUrl = new URL('.', location.href);

  $('room-code').replaceChildren(...[...roomCode].map((digit) => create('span', 'keycap', digit)));
  $('room-code').setAttribute('aria-label', `Oda kodu ${[...roomCode].join(' ')}`);
  $('bar-room').textContent = `Oda ${roomCode}`;
  $('join-url').textContent = (homeUrl.host + homeUrl.pathname).replace(/\/$/, '');

  // test=1: aynı tarayıcıda birden çok sekme ayrı oyuncu olabilsin.
  $('test-controller').href = `${joinUrl.href}&test=1`;

  $('qr').replaceChildren();
  if (typeof window.QRCode === 'function') {
    new window.QRCode($('qr'), {
      text: joinUrl.href,
      width: 512,
      height: 512,
      colorDark: '#08191b',
      colorLight: '#ffffff',
      correctLevel: window.QRCode.CorrectLevel.M,
    });
    $('qr').removeAttribute('title');
  } else {
    $('qr').textContent = 'QR kod yüklenemedi. Oda koduyla katılabilirsiniz.';
  }
}

// --- Oyuncular ---------------------------------------------------------------

function renderPlayers(players) {
  const slots = Array.from({ length: MAX_PLAYERS }, (_, index) => {
    const player = players[index];
    if (!player) return create('li', 'slot slot--empty', 'Boş');
    const slot = create('li', 'slot');
    slot.style.setProperty('--player', player.color);
    slot.classList.toggle('is-gone', !player.connected);
    slot.append(create('span', 'slot__name', player.name));
    if (!player.connected) slot.append(create('span', 'slot__state', 'Koptu, bekleniyor'));
    return slot;
  });
  $('slots').replaceChildren(...slots);
  $('player-count').textContent = `${players.length}/${MAX_PLAYERS}`;

  $('bar-players').replaceChildren(...players.map((player) => {
    const chip = create('li', 'chip', player.name);
    chip.style.setProperty('--player', player.color);
    chip.classList.toggle('is-gone', !player.connected);
    return chip;
  }));
  updateGameButtons();
}

// --- Oyun seçimi ---------------------------------------------------------------

function renderGames() {
  if (!catalog.length) {
    $('games').replaceChildren(create('li', 'game game--error', 'Kayıtlı oyun yok. js/games/registry.js dosyasına bir oyun ekleyin.'));
    return;
  }
  $('games').replaceChildren(...catalog.map(({ id, manifest, error }) => {
    const item = create('li', 'game');
    if (error) {
      item.classList.add('game--error');
      item.append(create('h3', '', id), create('p', '', `Yüklenemedi: ${error.message}`));
      return item;
    }
    const button = create('button', 'button', 'Başlat');
    button.type = 'button';
    button.dataset.game = id;
    button.setAttribute('aria-label', `${manifest.name} başlat`);
    button.addEventListener('click', () => startGame(manifest));
    const text = create('div', 'game__text');
    text.append(create('h3', '', manifest.name), create('p', '', manifest.description));
    item.append(text, create('p', 'game__need'), button);
    return item;
  }));
  updateGameButtons();
}

function updateGameButtons() {
  const connected = network.players.filter((player) => player.connected).length;
  for (const { id, manifest } of catalog ?? []) {
    if (!manifest) continue;
    const button = $('games').querySelector(`[data-game="${CSS.escape(id)}"]`);
    const missing = manifest.minPlayers - connected;
    button.disabled = missing > 0;
    button.previousElementSibling.textContent = missing > 0
      ? `${missing} oyuncu daha gerekiyor`
      : `${manifest.minPlayers}-${manifest.maxPlayers} oyuncu`;
  }
}

async function startGame(manifest) {
  if (session) return;
  showNotice(connectionNotice);
  showStage(true);
  const current = new GameSession({ manifest, container: $('stage'), network, onEnd: endGame });
  session = current;
  network.setActiveGame(manifest.id);
  try {
    await current.start();
  } catch (error) {
    console.error('[AirPad host] oyun başlatılamadı:', error);
    if (session !== current) return;
    endGame();
    showNotice(`${manifest.name} açılamadı: ${error.message}`);
  }
}

function endGame() {
  if (!session) return;
  session.stop();
  session = null;
  network.setActiveGame(null);
  showStage(false);
}

function showStage(playing) {
  document.body.dataset.view = playing ? 'stage' : 'lobby';
  $('lobby').hidden = playing;
  $('stage').hidden = !playing;
  $('back-to-lobby').hidden = !playing;
  $('bar-room').hidden = !playing;
  $('bar-players').hidden = !playing;
}

function create(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// --- Başlangıç -------------------------------------------------------------------

$('back-to-lobby').addEventListener('click', endGame);
window.addEventListener('pagehide', allowSleep);
// "Geri" tuşuyla bellekten dönen sayfanın odası kapanmıştır; yeniden açılması gerekir.
window.addEventListener('pageshow', (event) => { if (event.persisted) location.reload(); });

renderPlayers([]);
network.start();
keepAwake();
catalog = await loadCatalog();
renderGames();
