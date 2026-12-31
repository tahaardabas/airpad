/** Senkron Buzzer'ın kuralları ve işaretleri. İşaret, renkli bir zemine yazılmış bir renk adıdır; ikisi uyuşmayabilir. */
import { shuffle } from '../shared/voting-engine.js';

export const COLORS = Object.freeze([
  { name: 'kırmızı', value: '#e5383b' },
  { name: 'mavi', value: '#2667ff' },
  { name: 'sarı', value: '#ffd60a' },
  { name: 'yeşil', value: '#2dc653' },
  { name: 'mor', value: '#9d4edd' },
]);

export const KIND = Object.freeze({ COLOR: 'color', WORD: 'word', SAME: 'same' });

const TEXT = {
  [KIND.COLOR]: (name) => [`Zemin ${name} olunca bas`, `Zemin ${name} iken basma, başka renge dönünce bas`],
  [KIND.WORD]: (name) => [`“${upper(name)}” yazınca bas, zemine aldanma`, `“${upper(name)}” yazarken basma, yazı değişince bas`],
  [KIND.SAME]: () => ['Yazı ile zemin aynı renk olunca bas', 'Yazı ile zemin farklı renk olunca bas'],
};

export const ruleText = ({ kind, target, isReversed }) => TEXT[kind](target.name)[Number(isReversed)];

export function matches({ kind, target, isReversed }, { word, color }) {
  const isMatch = kind === KIND.COLOR ? color === target : kind === KIND.WORD ? word === target : word === color;
  return isMatch !== isReversed;
}

export function drawRule({ allowReversed }) {
  return {
    kind: pick(Object.values(KIND)),
    target: pick(COLORS),
    isReversed: allowReversed && Math.random() < 0.4,
  };
}

/** Önce tuzaklar, en sonda tek doğru işaret. Art arda gelen iki işaret hiç aynı olmaz, yoksa değiştiği görülmezdi. */
export function drawSignals(rule, trapCount) {
  const all = COLORS.flatMap((word) => COLORS.map((color) => ({ word, color })));
  const signals = [];
  for (let i = 0; i <= trapCount; i += 1) {
    const previous = signals.at(-1);
    const fitting = all.filter((signal) => matches(rule, signal) === (i === trapCount)
      && !(signal.word === previous?.word && signal.color === previous?.color));
    // Tuzakların yarısı bile bile kandırır: aranan renk yazıda ya da zeminde geçer.
    const lures = fitting.filter(({ word, color }) => word === rule.target || color === rule.target);
    signals.push(pick(lures.length && Math.random() < 0.5 ? lures : fitting));
  }
  return signals;
}

export const upper = (text) => text.toLocaleUpperCase('tr');

function pick(list) { return shuffle(list)[0]; }
