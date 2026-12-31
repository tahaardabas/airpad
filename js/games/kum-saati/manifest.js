export default {
  id: 'kum-saati',
  name: 'Kum Saati',
  description: 'Ekranı kumla dolduran geri sayım. Telefonlar aynı süreyi gösterir.',
  minPlayers: 0,
  maxPlayers: 15,
  defaultLayout: { type: 'custom' },
  settings: {
    seconds: 60,
    maxSeconds: 300,      // Kadranın tam turu (30-3600)
    bell: true,           // Süre bitince zil
    haptic: true,         // Süre bitince telefonlar titrer
    phoneSand: true,      // Kum telefonlarda da akar
    phoneControl: false,  // Telefonlar süreyi başlatıp durdurabilir
  },
};
