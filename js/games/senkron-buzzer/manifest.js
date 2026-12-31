export default {
  id: 'senkron-buzzer',
  name: 'Senkron Buzzer',
  description: 'Kurala uyan işaret çıkınca telefonuna ilk sen bas. Tuzağa basan puan kaybeder.',
  category: 'hiz',
  minPlayers: 2,
  maxPlayers: 15,
  defaultLayout: { type: 'custom' },
  settings: {
    rounds: 10,
    traps: 4,               // Doğru işaretten önce en fazla kaç tuzak gelir
    pace: 'normal',         // 'slow' | 'normal' | 'fast', süreler game.js PACE
    reversed: true,         // Ters komutlar da çıksın
    penalty: 'point',       // 'point' tuzağa basan 1 puan kaybeder | 'round' yalnızca o turu kaybeder
    voice: true,
    tones: true,
    haptic: true,
  },
};
