export default {
  id: 'bomba-kimde',
  name: 'Bomba Kimde?',
  description: 'Kategoriden bir şey söyle, bombayı devret. Fitil bitince elinde kalan patlar.',
  category: 'hiz',
  minPlayers: 2,
  maxPlayers: 15,
  defaultLayout: { type: 'custom' },
  settings: {
    rounds: 5,
    lives: 0,               // 0: patlatan 1 puan kaybeder | 2, 3, 5: canı biten elenir, son kalan kazanır
    fuse: 'normal',         // 'short' | 'normal' | 'long', aralıklar game.js FUSE
    order: 'ring',          // 'ring' sırayla | 'random'
    categoryBy: 'vote',     // 'vote' | 'random'
    seconds: 15,            // Kategori oylaması
    showFuse: false,        // Kalan süre görünsün
    voice: true,
    tones: true,
    haptic: true,
    sand: true,
  },
};
