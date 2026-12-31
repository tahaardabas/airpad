/** Oyunların ortak kullandığı ana ekran -> telefon mesajları. */
import { MSG } from '../../core/protocol.js';

export const TIMER_SYNC = 'TIMER_SYNC';
export const PICK_RESULT = 'PICK_RESULT';

/**
 * @param {{ state: string, totalTime: number, timeLeft: number }} timer  Süreler saniye
 *
 * Telefon ile ana ekranın saatleri birbirini tutmayabilir. Telefon bu yüzden endAt'e değil,
 * mesaj geldiği andaki timeLeft'e göre sayar; endAt yalnızca bilgi içindir.
 */
export function timerSync({ state, totalTime, timeLeft }, extra = {}) {
  const endAt = state === 'running' ? Date.now() + timeLeft * 1000 : null;
  return { type: TIMER_SYNC, state, totalTime, timeLeft, endAt, ...extra };
}

/** @param {Array<{ id: string, name: string|null }>} winners  Birden çoksa winnerId ilkidir */
export function pickResult(winners, mode) {
  return {
    type: PICK_RESULT,
    winnerId: winners[0].id,
    winnerName: winners[0].name,
    winners,
    mode,
    timestamp: Date.now(),
  };
}

export function haptic(pattern) {
  return { type: MSG.HAPTIC, pattern };
}
