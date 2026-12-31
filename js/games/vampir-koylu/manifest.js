export default {
  id: 'vampir-koylu',
  name: 'Vampir Köylü',
  description: 'Sesli moderatörlü gizli rol oyunu. Vampirler gece avlanır, köy gündüz oylar.',
  minPlayers: 4,
  maxPlayers: 15,
  defaultLayout: { type: 'custom' },

  /** Ana ekrandaki ayarların başlangıç değerleri. */
  settings: {
    voice: true,
    voiceMode: 'host-only',          // 'host-only' | 'all-devices'
    discussionSeconds: 90,
    allowSelfProtect: true,          // Doktor kendini koruyabilir
    preventConsecutiveProtect: true, // Doktor aynı kişiyi iki gece üst üste koruyamaz
    tieMode: 'none',                 // 'none' | 'revote' | 'random'
    smallGameDoctor: true,           // 4-5 kişilik oyunda da doktor olsun
  },
};
