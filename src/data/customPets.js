// Hewan dex milik Dragneel sendiri — bukan hasil tangkapan kartu Lucy.
// `animalDexStorage.seedCustomPets()` menyemainya setiap start supaya entri ini
// tetap ada walau `data/animal-dex.db` dibuat ulang di mesin lain.
// Statistik mengikuti urutan kartu: hp att pr / wp mg mr.
const CUSTOM_PETS = [
  {
    nameKey: 'dragneelmog',
    name: 'dragneelmog',
    alias: 'dragneel',
    rank: 'custom',
    stats: { hp: 99, attack: 99, protection: 99, wisdom: 99, magic: 99, mr: 99 },
  },
];

module.exports = { CUSTOM_PETS };
