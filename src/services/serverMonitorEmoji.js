// Emoji kustom untuk laporan server monitoring.
//
// Aset PNG di `assets/server-monitor/` diunggah ke emoji aplikasi bot (bukan
// emoji server) saat start, lalu token `<:nama:id>`-nya dipakai di embed.
// Tanpa unicode sama sekali: kalau emoji belum terpasang, teksnya tampil polos
// (`NEW SERVER`) alih-alih memakai emoji bawaan Discord.
//
// Pencocokan dilakukan berdasarkan nama, jadi emoji yang sudah diunggah manual
// lewat Developer Portal dengan nama sama langsung dipakai tanpa upload ulang.
const path = require('node:path');
const { createEmojiSet } = require('./appEmoji');

const ASSET_DIR = path.join(__dirname, '..', '..', 'assets', 'server-monitor');

// `key` dipakai kode, `name` adalah nama emoji Discord (2-32 karakter, a-z0-9_).
const DEFS = [
  { key: 'new', name: 'srv_new', file: 'srv_new.png' },
  { key: 'existing', name: 'srv_existing', file: 'srv_existing.png' },
  { key: 'rejoined', name: 'srv_rejoin', file: 'srv_rejoin.png' },
  { key: 'left', name: 'srv_left', file: 'srv_left.png' },
  { key: 'total', name: 'srv_total', file: 'srv_total.png' },
  { key: 'stats', name: 'srv_stats', file: 'srv_stats.png' },
];

const set = createEmojiSet({
  tag: 'ServerMonitorEmoji',
  defs: DEFS,
  assetDir: ASSET_DIR,
  cacheFile: () => path.join(process.cwd(), 'data', 'server-monitor-emojis.json'),
});

module.exports = {
  DEFS,
  ASSET_DIR,
  emoji: set.emoji,
  label: set.label,
  object: set.object,
  sync: set.sync,
  reset: set.reset,
  tokenFromEmoji: require('./appEmoji').tokenFromEmoji,
  cacheFile: set.cacheFile,
};
