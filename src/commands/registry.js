// Satu sumber kebenaran untuk slash command yang didaftarkan ke Discord.
// Dipakai `deploy-commands` (isi pendaftaran) dan `/botinfo` (jumlah command
// terdaftar), sehingga angka yang ditampilkan tidak bisa berbeda dari yang
// benar-benar dikirim ke Discord.
const boss = require('./boss');
const serverPrefix = require('./serverPrefix');
const donation = require('./donation');
const steal = require('./steal');
const botinfo = require('./botinfo');
const voiceStatus = require('./voiceStatus');
const mentionSnipe = require('./mentionSnipe');
const chess = require('../chess');

const SLASH_COMMANDS = [boss, serverPrefix, donation, steal, chess, botinfo, voiceStatus, mentionSnipe];

function commandCount() {
  return SLASH_COMMANDS.length;
}

module.exports = { SLASH_COMMANDS, commandCount };
