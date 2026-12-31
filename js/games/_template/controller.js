/**
 * İsteğe bağlı özel kumanda. Yalnızca düzen { type: 'custom' } iken telefonda çalışır.
 * Hazır düzenler yetiyorsa bu dosyayı silebilirsiniz.
 */
export default {
  /**
   * @param {object} api
   * @param {HTMLElement} api.container  Serbestçe doldurulacak kutu
   * @param {{ id, name, color }} api.player  Bu telefonun oyuncusu
   * @param {object} api.layoutConfig  Ana ekranın gönderdiği düzen; oyuna özel alanlar taşıyabilir
   * @param {(control, value) => void} api.sendInput  true/false, sayı, metin ya da küçük nesne
   * @param {(pattern) => void} api.vibrate
   */
  init({ container, player, layoutConfig, sendInput, vibrate }) {
    // Örnek: 0-100 arası kaydırıcı. Sık değişen sayılar kendiliğinden seyreltilir.
    const slider = document.createElement('input');
    slider.type = 'range';
    slider.setAttribute('aria-label', 'Güç');
    slider.style.cssText = 'width: 80%; height: 4rem; touch-action: none;';
    slider.addEventListener('input', () => sendInput('power', slider.valueAsNumber));
    container.append(slider);
  },

  /** Ana ekrandaki oyunun sendToPlayer/broadcast ile yolladığı, protokol dışı mesajlar. */
  onMessage(message) {},

  destroy() {},
};
