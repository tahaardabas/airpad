/**
 * Oyunun ana ekranda çalışan kısmı. Beş işlevin hepsi zorunludur.
 *
 * Aynı oyun art arda açılabilir; bu yüzden durumu burada değil init içinde sıfırlayın.
 */
import { MSG } from '../../core/protocol.js';

let game = null;

export default {
  /**
   * @param {object} api
   * @param {HTMLElement} api.container  Oyunun çizileceği boş, tam ekran kutu
   * @param {Array<{ id, name, color }>} api.players  Başlangıçta bağlı oyuncular
   * @param {(playerId, message) => void} api.sendToPlayer  Tek telefona mesaj
   * @param {(message) => void} api.broadcast  Oyundaki tüm telefonlara mesaj
   * @param {() => void} api.endGame  Oyunu bitirip lobiye döner
   */
  init({ container, players, sendToPlayer, broadcast, endGame }) {
    game = {
      container,
      sendToPlayer,
      broadcast,
      endGame,
      players: new Map(players.map((player) => [player.id, { ...player, score: 0 }])),
    };
    container.textContent = 'Oyun burada çizilecek.';
  },

  /** Hazır düzenlerde value, basınca true, bırakınca false olur. */
  onPlayerInput(playerId, control, value) {
    const player = game.players.get(playerId);
    if (!player || value !== true || control !== 'a') return;
    player.score += 1;
    game.sendToPlayer(playerId, { type: MSG.PLAYER_HUD, score: player.score });
    game.sendToPlayer(playerId, { type: MSG.HAPTIC, pattern: 40 });
  },

  /** Yeni gelen de, bağlantısı kopup dönen de buraya düşer; dönenin puanını koruyup telefonuna geri yollayın. */
  onPlayerJoin(player) {
    const current = { score: 0, ...game.players.get(player.id), ...player };
    game.players.set(player.id, current);
    game.sendToPlayer(player.id, { type: MSG.PLAYER_HUD, score: current.score });
  },

  /** Oyuncu geri dönebilir; kaydını hemen silmek yerine duraklatmayı düşünün. */
  onPlayerLeave(playerId) {},

  /** requestAnimationFrame, setInterval ve window/document dinleyicilerini burada kapatın. */
  destroy() {
    game = null;
  },
};
