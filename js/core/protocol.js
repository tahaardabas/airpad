/**
 * AirPad iletişim protokolü: mesaj tipleri, ortak sabitler ve doğrulama.
 *
 * Bu dosya hem ana ekranda hem telefonda çalışır; DOM'a ya da ağa dokunmaz.
 * Ağdan gelen hiçbir veri buradaki parse* işlevlerinden geçmeden kullanılmaz.
 */

export const MSG = Object.freeze({
  // Controller -> Host
  JOIN: 'JOIN',               // { playerId, name, color }
  INPUT: 'INPUT',             // { control, value, timestamp }
  PING: 'PING',               // {}

  // Host -> Controller
  LOBBY_STATE: 'LOBBY_STATE', // { players, activeGameId }
  GAME_START: 'GAME_START',   // { gameId, layoutConfig } (oyun sürerken düzen değiştirmek için de gönderilir)
  GAME_END: 'GAME_END',       // {}
  HAPTIC: 'HAPTIC',           // { pattern }
  PLAYER_HUD: 'PLAYER_HUD',   // { score, status, message }
  PONG: 'PONG',               // {} (PING yanıtı: telefon kopmayı ve gecikmeyi bununla ölçer)
  REJECTED: 'REJECTED',       // { reason } (oda dolu / aynı oyuncu başka sekmede açıldı)
});

export const REJECT_REASON = Object.freeze({
  ROOM_FULL: 'room-full',
  REPLACED: 'replaced',
});

/** Oda kodları herkese açık PeerJS sunucusunda ortak havuzda durur; önek çakışmayı azaltır. */
const PEER_ID_PREFIX = 'airpad-v1-';

export const MAX_PLAYERS = 15;
export const MAX_NAME_LENGTH = 14;

/** Renk sayısı MAX_PLAYERS'tan az olamaz: herkese ayrı renk verilir. Hepsi koyu yazıyla okunur. */
export const PLAYER_COLORS = Object.freeze([
  { value: '#ff6b6b', name: 'Kırmızı' },
  { value: '#ff9f45', name: 'Turuncu' },
  { value: '#ffe14d', name: 'Sarı' },
  { value: '#5fe08a', name: 'Yeşil' },
  { value: '#4fd8e8', name: 'Turkuaz' },
  { value: '#6ea8ff', name: 'Mavi' },
  { value: '#b794ff', name: 'Mor' },
  { value: '#ff8fd0', name: 'Pembe' },
  { value: '#f2f4f7', name: 'Beyaz' },
  { value: '#a3b1bb', name: 'Gri' },
  { value: '#c98d5b', name: 'Bronz' },
  { value: '#a9ad4a', name: 'Zeytin' },
  { value: '#e064e8', name: 'Eflatun' },
  { value: '#ffcdb0', name: 'Şeftali' },
  { value: '#b2f5dc', name: 'Nane' },
]);

export const TIMING = Object.freeze({
  PING_INTERVAL: 2000,     // Telefon bu aralıkla PING atar
  DEAD_AFTER: 7000,        // Bu kadar süre ses çıkmazsa bağlantı kopmuş sayılır
  REJOIN_GRACE: 60000,     // Kopan oyuncunun yeri bu kadar süre tutulur
  CONNECT_TIMEOUT: 12000,  // Tek bir bağlanma denemesinin süresi
  RECONNECT_LIMIT: 180000, // Telefon bu süreden sonra denemeyi bırakır
  ANALOG_GAP: 33,          // Sayı/nesne değerleri en fazla ~30 kez/sn gönderilir
});

const CONTROL_PATTERN = /^[\w.:-]{1,32}$/;
const PLAYER_ID_PATTERN = /^[\w-]{8,64}$/;

/** crypto.randomUUID yalnızca HTTPS'te var; yerel ağda (http://192.168...) da çalışması için bu kullanılır. */
export function randomId() {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function randomRoomCode() {
  const [value] = crypto.getRandomValues(new Uint32Array(1));
  return String(value % 10000).padStart(4, '0');
}

export function isRoomCode(value) {
  return typeof value === 'string' && /^\d{4}$/.test(value);
}

export function hostPeerId(roomCode) {
  return PEER_ID_PREFIX + roomCode;
}

export function isPlayerColor(value) {
  return PLAYER_COLORS.some((color) => color.value === value);
}

export function cleanName(value) {
  const text = String(value ?? '')
    .replace(/[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  return [...text].slice(0, MAX_NAME_LENGTH).join('').trim();
}

function isInputValue(value) {
  switch (typeof value) {
    case 'boolean': return true;
    case 'number': return Number.isFinite(value);
    case 'string': return value.length <= 200;
    case 'object': return value !== null && JSON.stringify(value).length <= 1000;
    default: return false;
  }
}

/** Telefondan gelen ham veriyi doğrular. Geçersizse null döner. */
export function parseControllerMessage(raw) {
  if (raw === null || typeof raw !== 'object') return null;
  switch (raw.type) {
    case MSG.JOIN: {
      const name = cleanName(raw.name);
      if (typeof raw.playerId !== 'string' || !PLAYER_ID_PATTERN.test(raw.playerId) || !name) return null;
      return {
        type: MSG.JOIN,
        playerId: raw.playerId,
        name,
        color: isPlayerColor(raw.color) ? raw.color : null,
      };
    }
    case MSG.INPUT:
      if (typeof raw.control !== 'string' || !CONTROL_PATTERN.test(raw.control)) return null;
      if (!isInputValue(raw.value)) return null;
      return {
        type: MSG.INPUT,
        control: raw.control,
        value: raw.value,
        timestamp: Number.isFinite(raw.timestamp) ? raw.timestamp : null,
      };
    case MSG.PING:
      return { type: MSG.PING };
    default:
      return null;
  }
}

/**
 * Ana ekrandan gelen ham veriyi doğrular. Tanınmayan tipler de geçer:
 * oyunlar kendi özel kumandalarına serbest mesaj gönderebilir.
 */
export function parseHostMessage(raw) {
  if (raw === null || typeof raw !== 'object' || typeof raw.type !== 'string') return null;
  if (raw.type === MSG.LOBBY_STATE && !Array.isArray(raw.players)) return null;
  if (raw.type === MSG.GAME_START && (raw.layoutConfig === null || typeof raw.layoutConfig !== 'object')) return null;
  return raw;
}
