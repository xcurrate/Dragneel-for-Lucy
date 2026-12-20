// Memperbarui deskripsi aplikasi Discord Dragneel sesuai `src/data/botProfile.js`.
//
// Jalankan: node scripts/set-bot-description.js
// Butuh DISCORD_TOKEN di .env. Deskripsi aplikasi tampil di profil bot dan
// halaman "Add to server" di Discord.
require('dotenv').config();
const { REST, Routes } = require('discord.js');
const { NAME, DESCRIPTION } = require('../src/data/botProfile');

const token = process.env.DISCORD_TOKEN;
if (!token) {
  console.error('Set DISCORD_TOKEN di .env');
  process.exit(1);
}

const rest = new REST({ version: '10' }).setToken(token);

rest.patch(Routes.currentApplication(), { body: { description: DESCRIPTION } })
  .then(application => {
    console.log(`${NAME}: deskripsi aplikasi diperbarui (${DESCRIPTION.length}/400 karakter).`);
    console.log(application.description);
  })
  .catch(error => {
    console.error('Gagal memperbarui deskripsi:', error.message);
    process.exitCode = 1;
  });
