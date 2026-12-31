export default {
  id: 'tek-kelime-casusu',
  name: 'Tek Kelime Casusu',
  description: 'Herkese aynı kelime gelir, casusa yakın bir başkası. Tek kelimelik ipuçlarından casusu bulun.',
  category: 'blof',
  minPlayers: 3,
  maxPlayers: 15,
  defaultLayout: { type: 'custom' },
  settings: {
    rounds: 5,
    spies: 1,               // Casuslar her zaman azınlıkta kalır; oyuncu azsa sayı düşer
    laps: 2,                // Herkes kaç ipucu verir
    clueMode: 'write',      // 'write' telefona yazılır | 'speak' sesli söylenir
    clueSeconds: 30,
    seconds: 60,
    tieRule: 'revote',      // 'revote' | 'none'
    spyKnows: false,        // Casus, casus olduğunu bilir
    holdToShow: true,       // Kelime yalnızca basılı tutunca görünür
    anonymous: false,       // Sonuçta kimin kime oy verdiği yazmaz
    voice: true,
    tones: true,
    haptic: true,
    sand: true,
  },
};
