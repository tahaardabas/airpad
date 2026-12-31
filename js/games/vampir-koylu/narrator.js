/**
 * Sesli moderatör: kısa bir sinyal çalar, ardından Türkçe metni okur.
 * Ana ekranda da telefonda da aynı sınıf çalışır.
 *
 * Tarayıcılar sesi ancak kullanıcı sayfaya dokunduktan sonra açar; unlock() bu yüzden
 * bir dokunuş olayının içinden çağrılmalıdır.
 */
export const TONE = Object.freeze({
  NIGHT: 'night', WAKE: 'wake', SLEEP: 'sleep', DAY: 'day', VOTE: 'vote', WARN: 'warn', END: 'end',
});

/** Her nota: [frekans, başlangıç sn, süre sn] */
const MELODIES = {
  [TONE.NIGHT]: [[392, 0, 0.4], [294, 0.3, 0.7]],
  [TONE.WAKE]: [[523, 0, 0.18], [784, 0.16, 0.35]],
  [TONE.SLEEP]: [[784, 0, 0.18], [523, 0.16, 0.35]],
  [TONE.DAY]: [[523, 0, 0.2], [659, 0.16, 0.2], [784, 0.32, 0.5]],
  [TONE.VOTE]: [[660, 0, 0.14], [660, 0.22, 0.2]],
  [TONE.WARN]: [[880, 0, 0.1]],
  [TONE.END]: [[523, 0, 0.2], [659, 0.18, 0.2], [784, 0.36, 0.2], [1047, 0.54, 0.7]],
};

const synth = window.speechSynthesis ?? null;

function turkishVoice() {
  return synth?.getVoices().find((voice) => voice.lang.replace('_', '-').toLowerCase().startsWith('tr')) ?? null;
}

/** Ses listesi bazı tarayıcılarda geç yüklenir; bu yüzden kısa süre beklenir. */
export function hasTurkishVoice() {
  if (!synth) return Promise.resolve(false);
  if (synth.getVoices().length) return Promise.resolve(Boolean(turkishVoice()));
  return new Promise((resolve) => {
    const done = () => resolve(Boolean(turkishVoice()));
    synth.addEventListener('voiceschanged', done, { once: true });
    setTimeout(done, 2000);
  });
}

export class Narrator {
  enabled = true;
  #audio = null;
  #utterance = null; // Tarayıcı, başvurusu kalmayan konuşmayı yarıda kesebiliyor
  #timers = new Set();
  #finish = null;

  unlock() {
    const Audio = window.AudioContext ?? window.webkitAudioContext;
    if (!this.#audio && Audio) {
      this.#audio = new Audio();
      if (synth && !synth.speaking) synth.speak(new SpeechSynthesisUtterance(''));
    }
    if (this.#audio?.state === 'suspended') this.#audio.resume();
  }

  /**
   * Önceki anonsu keser, sinyali çalıp metni okur.
   * Söz bitince çözülür. Ses kapalıysa ya da çalışmıyorsa metnin okunma süresi kadar bekler;
   * böylece oyun ses olmadan da aynı ritimde ilerler.
   */
  play(text, tone) {
    this.stop();
    const toneLength = this.signal(tone);
    const readingTime = 1200 + text.length * 65;

    return new Promise((resolve) => {
      const finish = () => {
        if (this.#finish !== finish) return;
        this.#finish = null;
        this.#clearTimers();
        resolve();
      };
      this.#finish = finish;

      if (!this.enabled || !synth) {
        this.#later(finish, readingTime);
        return;
      }
      // cancel() hemen ardından gelen speak() çağrısını bazı tarayıcılar yutar; sinyal süresi bunu da çözer.
      this.#later(() => {
        const startedAt = performance.now();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = 'tr-TR';
        utterance.voice = turkishVoice();
        utterance.rate = 0.95;
        // Ses motoru anında "bitti" derse aslında okumamıştır; altyazı okunana kadar beklenir.
        const ended = () => {
          const spoken = performance.now() - startedAt;
          this.#later(finish, spoken < text.length * 25 ? readingTime - spoken : 250);
        };
        utterance.onend = ended;
        utterance.onerror = ended;
        this.#utterance = utterance;
        synth.speak(utterance);
        this.#later(finish, readingTime * 2 + 3000); // onend hiç gelmezse oyun takılmasın
      }, toneLength + 120);
    });
  }

  /** @returns {number} Sinyalin süresi (ms) */
  signal(tone) {
    const melody = MELODIES[tone];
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

  /** Konuşmayı keser; bekleyen play() çözülür. */
  stop() {
    this.#clearTimers();
    synth?.cancel();
    this.#utterance = null;
    this.#finish?.();
  }

  destroy() {
    this.stop();
    this.#audio?.close();
    this.#audio = null;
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
