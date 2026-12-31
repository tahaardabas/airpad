/** controller.html kontrolcüsü: katılma formu, bağlantı durumu, HUD ve kumanda. */
import { ControllerUI, LAYOUT } from './core/controller-ui.js';
import { loadControllerModule } from './core/game-loader.js';
import { ControllerNetwork, LINK } from './core/network-controller.js';
import { MSG, PLAYER_COLORS, cleanName, isPlayerColor, isRoomCode, randomId } from './core/protocol.js';
import { allowSleep, keepAwake } from './core/wake-lock.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);

// Normalde kimlik telefonda kalıcıdır; QR yeniden okutulunca aynı oyuncu döner.
// ?test=1 ile her sekme ayrı oyuncu olur.
const storage = params.has('test') ? sessionStorage : localStorage;
const KEYS = { id: 'airpad.playerId', profile: 'airpad.profile', joined: 'airpad.joinedRoom' };

const STATUS_TEXT = {
  [LINK.IDLE]: 'Bağlı değil',
  [LINK.CONNECTING]: 'Bağlanıyor',
  [LINK.CONNECTED]: 'Bağlandı',
  [LINK.RECONNECTING]: 'Koptu',
  [LINK.FAILED]: 'Koptu',
};

const FAILURES = {
  'room-not-found': 'Bu kodla açık bir oda yok. Ana ekrandaki kodu kontrol et.',
  'room-full': 'Oda dolu. Bir oyuncu ayrılınca tekrar dene.',
  replaced: 'Bu kumanda başka bir sekmede açıldı. Burada devam etmek için yeniden katıl.',
  lost: 'Ana ekrana ulaşılamıyor. Oda hâlâ açıksa yeniden katılabilirsin.',
  offline: 'İnternete ulaşılamıyor. Bağlantını kontrol edip yeniden dene.',
  blocked: 'Ana ekranla bağlantı kurulamadı. Telefonu ana ekranla aynı Wi-Fi ağına bağlayıp yeniden dene; bazı mobil ve misafir ağları bu bağlantıyı engeller.',
  library: 'Bağlantı kitaplığı yüklenemedi. İnternetini kontrol edip sayfayı yenile.',
  browser: 'Bu tarayıcı desteklenmiyor. Güncel Chrome ya da Safari ile aç.',
};

const playerId = readPlayerId();
const profile = readProfile();
let roomCode = null;
let activeGame = null; // GAME_START ile gelen gameId
let hud = {};

const ui = new ControllerUI({
  container: $('surface'),
  sendInput: (control, value) => network.sendInput(control, value),
  vibrate,
  loadCustomModule: loadControllerModule,
});

const network = new ControllerNetwork({
  onStatus: handleStatus,
  onMessage: handleMessage,
  onLatency: (milliseconds) => { $('link-status').textContent = `${STATUS_TEXT[LINK.CONNECTED]}, ${milliseconds} ms`; },
});

// --- Kimlik ve profil -------------------------------------------------------------

function readPlayerId() {
  let id = storage.getItem(KEYS.id);
  if (!id) {
    id = randomId();
    storage.setItem(KEYS.id, id);
  }
  return id;
}

function readProfile() {
  let saved = null;
  try {
    saved = JSON.parse(storage.getItem(KEYS.profile));
  } catch {
    // Bozuk kayıt: varsayılanlarla devam edilir.
  }
  const randomColor = PLAYER_COLORS[Math.floor(Math.random() * PLAYER_COLORS.length)].value;
  return {
    name: cleanName(saved?.name),
    color: isPlayerColor(saved?.color) ? saved.color : randomColor,
  };
}

function setColor(color) {
  profile.color = color;
  document.body.style.setProperty('--player', color);
  document.querySelector('meta[name="theme-color"]').content = color;
}

// --- Katılma formu ------------------------------------------------------------------

function renderColors() {
  $('colors').replaceChildren(...PLAYER_COLORS.map(({ value, name }) => {
    const label = document.createElement('label');
    label.className = 'color';
    label.style.setProperty('--swatch', value);
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'color';
    input.value = value;
    input.checked = value === profile.color;
    input.setAttribute('aria-label', name);
    input.addEventListener('change', () => setColor(value));
    label.append(input);
    return label;
  }));
}

function showForm(error) {
  document.body.dataset.view = 'join';
  $('join').hidden = false;
  $('play').hidden = true;
  $('join-error').textContent = error ?? '';
  $('join-error').hidden = !error;
  renderColors();
}

function join() {
  const code = $('room').value.trim();
  const name = cleanName($('name').value);
  if (!isRoomCode(code)) {
    showForm('Ana ekrandaki 4 haneli oda kodunu gir.');
    $('room').focus();
    return;
  }
  if (!name) {
    showForm('Ana ekranda görünecek bir ad yaz.');
    $('name').focus();
    return;
  }
  roomCode = code;
  profile.name = name;
  storage.setItem(KEYS.profile, JSON.stringify(profile));

  // Sayfa yenilenirse aynı odaya dönebilmek için kod adreste de durur.
  params.set('room', code);
  history.replaceState(null, '', `?${params}`);

  document.activeElement?.blur();
  document.body.dataset.view = 'play';
  $('join').hidden = true;
  $('play').hidden = false;
  showWaiting();
  keepAwake();
  network.connect({ roomCode: code, playerId, ...profile });
}

function leave() {
  sessionStorage.removeItem(KEYS.joined);
  network.close();
  allowSleep();
  showForm();
}

// --- Bağlantı durumu ------------------------------------------------------------------

function handleStatus(state, { reason, attempts }) {
  $('link-status').dataset.state = state;
  $('link-status').textContent = STATUS_TEXT[state];
  ui.updateInfo({ name: profile.name, statusText: STATUS_TEXT[state] });

  if (state === LINK.CONNECTED) {
    sessionStorage.setItem(KEYS.joined, roomCode);
    $('overlay').hidden = true;
  } else if (state === LINK.FAILED) {
    if (reason !== 'lost') sessionStorage.removeItem(KEYS.joined);
    allowSleep();
    showForm(FAILURES[reason] ?? FAILURES.lost);
  } else if (state !== LINK.IDLE) {
    ui.releaseAll();
    const lost = state === LINK.RECONNECTING;
    $('overlay-title').textContent = lost ? 'Bağlantı koptu' : 'Bağlanıyor';
    if (attempts > 1) {
      $('overlay-text').textContent = 'Hâlâ deneniyor. Telefonun ana ekranla aynı Wi-Fi ağında olduğundan emin ol.';
    } else {
      $('overlay-text').textContent = lost ? 'Kendiliğinden yeniden bağlanıyor, yerin korunuyor.' : `Oda ${roomCode} aranıyor.`;
    }
    $('overlay').hidden = false;
  }
}

// --- Ana ekrandan gelen mesajlar ----------------------------------------------------------

function handleMessage(message) {
  switch (message.type) {
    case MSG.LOBBY_STATE: {
      const me = message.players.find((player) => player.id === playerId);
      if (me && isPlayerColor(me.color) && me.color !== profile.color) {
        // Seçilen renk doluysa ana ekran boş bir renk verir.
        setColor(me.color);
        network.updateProfile({ color: me.color });
      }
      ui.updateInfo({ playerCount: message.players.filter((player) => player.connected).length });
      if (message.activeGameId === null && activeGame) endGame();
      break;
    }
    case MSG.GAME_START:
      if (message.gameId !== activeGame) setHud(null);
      activeGame = message.gameId;
      renderLayout(message.layoutConfig);
      break;
    case MSG.GAME_END:
      endGame();
      break;
    case MSG.HAPTIC:
      vibrate(message.pattern);
      break;
    case MSG.PLAYER_HUD:
      setHud(message);
      break;
    default:
      ui.dispatch(message);
  }
}

function endGame() {
  activeGame = null;
  setHud(null);
  showWaiting();
}

function showWaiting() {
  renderLayout({ type: LAYOUT.WAITING });
}

function renderLayout(layoutConfig) {
  // Oyun sırasında yanlışlıkla basılmasın diye "Ayrıl" yalnızca bekleme ekranında görünür.
  $('leave').hidden = layoutConfig.type !== LAYOUT.WAITING;
  ui.render(layoutConfig, { gameId: activeGame, player: { id: playerId, ...profile } });
  ui.updateInfo({ name: profile.name, statusText: STATUS_TEXT[network.state] });
}

/** Gönderilmeyen alan eski değerini korur; null gönderilen alan temizlenir. */
function setHud(update) {
  hud = update ? { ...hud, ...update } : {};
  $('hud-score').textContent = hud.score ?? '';
  $('hud-status').textContent = hud.status ?? '';
  $('hud-message').textContent = hud.message ?? '';
}

/** iPhone titreşimi desteklemez; orada ekran kısa süre parlar. */
function vibrate(pattern = 50) {
  if (typeof navigator.vibrate === 'function' && navigator.vibrate(pattern)) return;
  $('surface').animate([{ filter: 'brightness(1.6)' }, { filter: 'none' }], { duration: 180 });
}

// --- Başlangıç ------------------------------------------------------------------------------

$('join-form').addEventListener('submit', (event) => {
  event.preventDefault();
  join();
});
$('leave').addEventListener('click', leave);

// Kaydırma, yakınlaştırma ve metin seçimi controller.css'te kapalı; bunlar CSS'in yetmediği yerler.
$('play').addEventListener('contextmenu', (event) => event.preventDefault());
document.addEventListener('gesturestart', (event) => event.preventDefault());
document.addEventListener('visibilitychange', () => { if (document.hidden) ui.releaseAll(); });
window.addEventListener('blur', () => ui.releaseAll());

setColor(profile.color);
$('name').value = profile.name;
if (isRoomCode(params.get('room'))) $('room').value = params.get('room');
showForm();

// Sayfa yenilendiyse ya da tarayıcı sekmeyi geri yüklediyse formu atla.
const joinedRoom = sessionStorage.getItem(KEYS.joined);
if (joinedRoom && joinedRoom === $('room').value && profile.name) join();
else if ($('room').value && !profile.name) $('name').focus();
