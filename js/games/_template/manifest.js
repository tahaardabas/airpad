/** Oyunun kimliği. Klasörü kopyaladıktan sonra id'yi klasör adıyla aynı yapın. */
export default {
  id: '_template',
  name: 'Yeni oyun',
  description: 'Ana ekrandaki listede görünecek tek cümlelik açıklama.',
  minPlayers: 1,
  maxPlayers: 8,

  // Oyun başlarken telefonlarda açılacak kumanda. Seçenekler:
  //   { type: 'buzzer', label: 'BAS' }
  //   { type: 'left-right-action', actions: [{ control: 'jump', label: 'Zıpla' }] }
  //   { type: 'dpad-actions', actions: [{ control: 'a', label: 'A' }, { control: 'b', label: 'B' }] }
  //   { type: 'waiting', message: 'Sıranı bekle' }
  //   { type: 'custom' }  -> bu klasördeki controller.js çizilir
  defaultLayout: { type: 'dpad-actions' },
};
