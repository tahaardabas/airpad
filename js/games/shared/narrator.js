/**
 * Oyunların ortak anlatıcısı: kısa bir ton çalar, ardından Türkçe metni okur.
 * Konuşma ve tonlar ayrı ayrı kapatılabilir; ikisi de kapalıyken oyun aynı ritimde ilerler.
 *
 * Tarayıcılar sesi ancak kullanıcı sayfaya dokunduktan sonra açar; unlock() bu yüzden
 * bir dokunuş olayının içinden çağrılmalıdır.
 */
import { Chime } from '../_shared/chime.js';

export const TONE = Object.freeze({
  START: 'start', TURN: 'turn', TICK: 'tick', ALERT: 'alert', REVEAL: 'reveal',
  SUCCESS: 'success', FAIL: 'fail', BOOM: 'boom', END: 'end',
});

/** Her nota: [frekans, başlangıç sn, süre sn] */
const MELODIES = {
  [TONE.START]: [[523, 0, 0.18], [784, 0.16, 0.35]],
  [TONE.TURN]: [[660, 0, 0.14], [660, 0.22, 0.2]],
  [TONE.TICK]: [[1200, 0, 0.05]],
  [TONE.ALERT]: [[880, 0, 0.12], [880, 0.18, 0.12]],
  [TONE.REVEAL]: [[392, 0, 0.18], [494, 0.16, 0.18], [587, 0.32, 0.45]],
  [TONE.SUCCESS]: [[659, 0, 0.14], [880, 0.12, 0.3]],
  [TONE.FAIL]: [[330, 0, 0.2], [233, 0.18, 0.45]],
  [TONE.BOOM]: [[110, 0, 0.9], [73, 0, 1.1], [55, 0.05, 1.3]],
  [TONE.END]: [[523, 0, 0.2], [659, 0.18, 0.2], [784, 0.36, 0.2], [1047, 0.54, 0.7]],
};

const synth = globalThis.speechSynthesis ?? null;

function turkishVoice() {
  return synth?.getVoices().find((voice) => voice.lang.replace('_', '-').toLowerCase().startsWith('tr')) ?? null;
}

/** Cihazda Türkçe ses var mı? Liste bazı tarayıcılarda geç yüklenir; bu yüzden kısa süre beklenir. */
export function hasTurkishVoice() {
  if (!synth) return Promise.resolve(false);
  if (synth.getVoices().length) return Promise.resolve(Boolean(turkishVoice()));
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      synth.removeEventListener('voiceschanged', done);
      resolve(Boolean(turkishVoice()));
    };
    const timer = setTimeout(done, 2000);
    synth.addEventListener('voiceschanged', done);
  });
}

export class Narrator {
  voiceEnabled = true;
  #chime = new Chime();
  #utterance = null; // Tarayıcı, başvurusu kalmayan konuşmayı yarıda kesebiliyor
  #timers = new Set();
  #finish = null;
  #destroyed = false;

  get toneEnabled() { return this.#chime.enabled; }
  set toneEnabled(value) { this.#chime.enabled = value; }

  unlock() {
    if (this.#destroyed) return;
    const isFirst = this.#chime.unlock();
    if (isFirst && synth && !synth.speaking) synth.speak(new SpeechSynthesisUtterance(''));
  }

  /** @returns {number} Tonun süresi (ms); ses kapalıysa 0 */
  signal(tone) {
    return this.#chime.play(MELODIES[tone]);
  }

  /**
   * Önceki anonsu keser, tonu çalıp metni okur.
   * @param {string} text
   * @param {{ tone?: string }} [options]
   * @returns {Promise<boolean>} Sonuna kadar gittiyse true; stop(), destroy() ya da yeni bir anons kestiyse false
   */
  say(text, { tone } = {}) {
    if (this.#destroyed) return Promise.resolve(false);
    this.stop();
    const toneLength = this.signal(tone);
    const readingTime = 1200 + text.length * 65;

    return new Promise((resolve) => {
      const finish = (completed) => {
        if (this.#finish !== finish) return;
        this.#finish = null;
        this.#clearTimers();
        resolve(completed);
      };
      this.#finish = finish;

      if (!this.voiceEnabled || !synth) {
        this.#later(() => finish(true), readingTime);
        return;
      }
      // cancel() hemen ardından gelen speak() çağrısını bazı tarayıcılar yutar; bu bekleme onu da çözer.
      this.#later(() => {
        const startedAt = Date.now();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = 'tr-TR';
        utterance.voice = turkishVoice();
        utterance.rate = 0.95;
        // Ses motoru anında "bitti" derse aslında okumamıştır; altyazı okunana kadar beklenir.
        const ended = () => {
          const spoken = Date.now() - startedAt;
          this.#later(() => finish(true), spoken < text.length * 25 ? readingTime - spoken : 250);
        };
        utterance.onend = ended;
        utterance.onerror = ended;
        this.#utterance = utterance;
        synth.speak(utterance);
        this.#later(() => finish(true), readingTime * 2 + 3000); // onend hiç gelmezse oyun takılmasın
      }, toneLength + 120);
    });
  }

  /** Konuşmayı keser; bekleyen say() false ile çözülür. */
  stop() {
    this.#clearTimers();
    synth?.cancel();
    if (this.#utterance) {
      this.#utterance.onend = null;
      this.#utterance.onerror = null;
      this.#utterance = null;
    }
    this.#finish?.(false);
  }

  /** Oyunun destroy() kancasında çağrılır. Sonradan gelen say() ve signal() çağrıları sessizce biter. */
  destroy() {
    this.#destroyed = true;
    this.stop();
    this.#chime.close();
  }

  #later(action, delay) {
    const timer = setTimeout(() => {
      this.#timers.delete(timer);
      action();
    }, Math.max(0, delay));
    this.#timers.add(timer);
  }

  #clearTimers() {
    this.#timers.forEach(clearTimeout);
    this.#timers.clear();
  }
}
