export default {
  id: 'parmak-secici',
  name: 'Choose!',
  description: 'Herkes parmağını ekrana ya da telefonuna basılı tutar, kura aralarından seçer.',
  minPlayers: 0,
  maxPlayers: 15,
  defaultLayout: { type: 'custom' },
  settings: {
    winnerCount: 1,      // Kaç kişi seçilsin
    idleMs: 3000,        // Son parmaktan sonra kuranın başlaması için geçen süre
    selectMs: 3000,      // Seçim heyecanının süresi
    cancelOnLift: true,  // Seçim sürerken seçilen parmak kalkarsa kura iptal
    sound: true,
  },
};
