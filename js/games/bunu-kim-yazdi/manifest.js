export default {
  id: 'bunu-kim-yazdi',
  name: 'Bunu Kim Yazdı?',
  description: 'Herkes telefonundan bir cümle yazar. Cümleler adsız okunur, kimin yazdığını bulan puan alır.',
  category: 'blof',
  minPlayers: 3,
  maxPlayers: 15,
  defaultLayout: { type: 'custom' },
  settings: {
    rounds: 2,              // Bir turda yazılan her cümle ayrı ayrı oylanır
    writeSeconds: 90,
    seconds: 30,
    authorBonus: 'flat',    // 'off' | 'flat' (en az biri yanıldıysa 1) | 'each' (yanılan kişi başına 1)
    anonymous: false,       // Sonuçta kimin ne tahmin ettiği yazmaz
    voice: true,
    tones: true,
    haptic: true,
    sand: true,
  },
};
