export default {
  id: 'oyuncu-oylama',
  name: 'Oyuncu Oylama',
  description: 'En geç kalan kim? Bu ödül kime verilir? Herkes telefonundan birini seçer.',
  category: 'oylama',
  minPlayers: 3,
  maxPlayers: 15,
  defaultLayout: { type: 'custom' },
  settings: {
    rounds: 8,
    seconds: 30,
    tieRule: 'random',      // 'none' | 'revote' | 'random' | 'minority'
    awardPoints: true,      // Seçilen oyuncu 1 puan alır (sandıkta puanı sandık belirler)
    allowSelfVote: false,
    anonymous: true,        // Sonuçta kimin kime oy verdiği yazmaz
    voice: true,
    tones: true,
    haptic: true,
    sand: true,
  },
};
