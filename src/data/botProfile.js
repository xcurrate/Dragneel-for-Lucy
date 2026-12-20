// Identitas publik Dragneel: satu sumber teks untuk deskripsi aplikasi Discord,
// README, dan presence. Batas Discord: deskripsi aplikasi 400 karakter dan bio
// (About Me) 190 karakter, jadi jangan menambah teks tanpa mengecek panjangnya
// (`test/botProfile.test.js` menjaga batas ini).
const NAME = 'Dragneel';

const TAGLINE = 'Game, fun, dan alat bantu komunitas dalam satu bot Discord.';

// Dipakai `scripts/set-bot-description.js` (PATCH /applications/@me).
const DESCRIPTION = 'Dragneel adalah bot Discord mandiri untuk main dan komunitas. '
  + 'Main catur PvP/PvE dengan papan gambar dan leaderboard, Family 100, Cepat Tepat, '
  + 'dan simulasi battle tim. Lengkap dengan Animal Dex, pet & hunt tracker, battle log '
  + 'yang bisa dibagikan, serta alat bantu Lucy: pelacak boss, pengingat, counter, panel tim, '
  + 'dan dashboard web.';

// Teks pendek untuk bio profil bot (diisi manual di Developer Portal).
const BIO = 'Bot Discord game & komunitas: catur PvP/PvE, Family 100, Cepat Tepat, '
  + 'simulasi battle, Animal Dex, plus pelacak boss Lucy.';

module.exports = { NAME, TAGLINE, DESCRIPTION, BIO };
