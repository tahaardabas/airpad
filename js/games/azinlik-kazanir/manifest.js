export default {
  id: 'azinlik-kazanir',
  name: 'Azınlık Kazanır',
  description: 'İki seçenekten birini gizlice seç. Az kişinin seçtiği taraf puanı alır.',
  category: 'oylama',
  minPlayers: 3,
  maxPlayers: 15,
  defaultLayout: { type: 'custom' },
  settings: {
    rounds: 8,
    seconds: 20,
    multiplier: 'flat',      // 'flat': azınlık +1 | 'scaled': azınlık küçüldükçe daha çok
    allSamePenalty: false,   // Herkes aynı tarafı seçerse -1
    anonymous: false,        // Sonuçta kimin hangi tarafta olduğu yazmaz
    voice: true,
    tones: true,
    haptic: true,
    sand: true,
  },
};
