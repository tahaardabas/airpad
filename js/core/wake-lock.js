/**
 * Ekranın kendiliğinden kapanmasını engeller (Screen Wake Lock API).
 *
 * Yalnızca HTTPS'te ve localhost'ta çalışır. Desteklenmiyorsa sessizce vazgeçilir;
 * uygulama yine çalışır, yalnızca ekran cihazın kendi süresine göre kapanabilir.
 */
let wanted = false;
let sentinel = null;
let listening = false;

export async function keepAwake() {
  if (!('wakeLock' in navigator)) {
    console.info('[AirPad] Ekranı açık tutma bu tarayıcıda ya da bağlantıda yok (HTTPS gerekir).');
    return false;
  }
  wanted = true;
  if (!listening) {
    listening = true;
    // Sekme arka plana geçince kilit düşer; öne gelince ve ilk dokunuşta yeniden alınır.
    document.addEventListener('visibilitychange', acquire);
    document.addEventListener('pointerdown', acquire);
  }
  return acquire();
}

export async function allowSleep() {
  wanted = false;
  await sentinel?.release();
  sentinel = null;
}

async function acquire() {
  if (!wanted || document.visibilityState !== 'visible') return false;
  if (sentinel && !sentinel.released) return true;
  try {
    sentinel = await navigator.wakeLock.request('screen');
    return true;
  } catch (error) {
    console.info('[AirPad] Ekran kilidi alınamadı, sonraki dokunuşta yeniden denenecek:', error.name);
    return false;
  }
}
