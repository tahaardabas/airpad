export default {
  id: 'kaos-acik-artirma',
  name: 'Kaos Açık Artırma',
  description: 'Sandığa gizli teklif ver. En yüksek teklif sandığı alır, ama içinden ceza da çıkabilir.',
  category: 'blof',
  minPlayers: 2,
  maxPlayers: 15,
  defaultLayout: { type: 'custom' },
  settings: {
    rounds: 8,
    budget: 100,            // Başlangıç bütçesi
    income: 10,             // Her yeni turda herkesin bütçesine eklenir
    risk: 'mixed',          // 'none' | 'mixed' | 'all': riskli sandıkların payı
    insider: true,          // Riskli sandığın içini rastgele bir oyuncu önceden bilir
    tieRule: 'extend',      // 'none' kimse alamaz | 'extend' uzatma | 'choose' Choose! kurası
    seconds: 30,
    voice: true,
    tones: true,
    haptic: true,
    sand: true,
  },
};
