/**
 * Kısa sinyal sesleri (Web Audio). Ses dosyası yüklenmez.
 * Tarayıcılar sesi ancak kullanıcı sayfaya dokunduktan sonra açar; unlock() bir dokunuş
 * olayının içinden çağrılmalıdır.
 */
export class Chime {
  enabled = true;
  #audio = null;

  /** @returns {boolean} Ses ilk kez açıldıysa true */
  unlock() {
    const Audio = window.AudioContext ?? window.webkitAudioContext;
    const isFirst = !this.#audio && Boolean(Audio);
    if (isFirst) this.#audio = new Audio();
    if (this.#audio?.state === 'suspended') this.#audio.resume();
    return isFirst;
  }

  /**
   * @param {Array<[number, number, number]>} melody  Her nota: [frekans, başlangıç sn, süre sn]
   * @returns {number} Sinyalin süresi (ms); ses kapalıysa 0
   */
  play(melody) {
    if (!melody || !this.enabled || !this.#audio) return 0;
    if (this.#audio.state === 'suspended') this.#audio.resume();
    const start = this.#audio.currentTime + 0.02;
    for (const [frequency, offset, duration] of melody) {
      const oscillator = this.#audio.createOscillator();
      const gain = this.#audio.createGain();
      oscillator.type = 'triangle';
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, start + offset);
      gain.gain.exponentialRampToValueAtTime(0.25, start + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + offset + duration);
      oscillator.connect(gain).connect(this.#audio.destination);
      oscillator.start(start + offset);
      oscillator.stop(start + offset + duration);
    }
    return Math.max(...melody.map(([, offset, duration]) => offset + duration)) * 1000;
  }

  close() {
    this.#audio?.close();
    this.#audio = null;
  }
}
