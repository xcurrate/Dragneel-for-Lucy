// Emoji kustom untuk laporan server monitoring.
//
// Aset PNG di `assets/server-monitor/` diunggah ke emoji aplikasi bot (bukan
// emoji server) saat start, lalu token `<:nama:id>`-nya dipakai di embed.
// Tanpa unicode sama sekali: kalau emoji belum terpasang, teksnya tampil polos
// (`NEW SERVER`) alih-alih memakai emoji bawaan Discord.
//
// Pencocokan dilakukan berdasarkan nama, jadi emoji yang sudah diunggah manual
// lewat Developer Portal dengan nama sama langsung dipakai tanpa upload ulang.
const fs = require('node:fs');
const path = require('node:path');

const ASSET_DIR = path.join(__dirname, '..', '..', 'assets', 'server-monitor');
const CACHE_FILE = () => path.join(process.cwd(), 'data', 'server-monitor-emojis.json');
const MAX_BYTES = 256 * 1024;

// `key` dipakai kode, `name` adalah nama emoji Discord (2-32 karakter, a-z0-9_).
const DEFS = [
  { key: 'new', name: 'srv_new', file: 'srv_new.png' },
  { key: 'existing', name: 'srv_existing', file: 'srv_existing.png' },
  { key: 'rejoined', name: 'srv_rejoin', file: 'srv_rejoin.png' },
  { key: 'left', name: 'srv_left', file: 'srv_left.png' },
  { key: 'total', name: 'srv_total', file: 'srv_total.png' },
  { key: 'stats', name: 'srv_stats', file: 'srv_stats.png' },
];

const byKey = new Map(DEFS.map(def => [def.key, def]));
const byName = new Map(DEFS.map(def => [def.name, def]));

let tokens = loadCache();
let syncPromise = null;
let warned = false;

function loadCache() {
  try {
    const raw = JSON.parse(fs.readFileSync(CACHE_FILE(), 'utf8'));
    const out = {};
    for (const [name, token] of Object.entries(raw || {})) {
      if (!byName.has(name)) continue;
      if (typeof token !== 'string' || !/:(\d+)>$/.test(token)) continue;
      out[name] = token;
    }
    return out;
  } catch {
    return {};
  }
}

function saveCache() {
  try {
    const file = CACHE_FILE();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(tokens, null, 2) + '\n');
  } catch (error) {
    console.warn('[ServerMonitorEmoji] simpan cache:', error.message);
  }
}

function tokenFromEmoji(emoji) {
  if (!emoji) return null;
  const viaString = typeof emoji.toString === 'function' ? emoji.toString() : '';
  if (/^<a?:\w+:\d+>$/.test(viaString)) return viaString;
  if (emoji.id && emoji.name) return `<${emoji.animated ? 'a' : ''}:${emoji.name}:${emoji.id}>`;
  return null;
}

// Token siap pakai untuk satu status, atau string kosong bila belum terpasang.
function emoji(key) {
  const def = byKey.get(key);
  if (!def) return '';
  return tokens[def.name] || '';
}

// Judul/baris dengan emoji di depan, tanpa spasi menggantung saat emoji kosong.
function label(key, text) {
  const icon = emoji(key);
  return icon ? `${icon} ${text}` : String(text);
}

function warn(message) {
  if (warned) return;
  warned = true;
  console.warn('[ServerMonitorEmoji] ' + message);
}

// Unggah emoji yang belum ada di aplikasi bot. Hasilnya di-cache ke
// `data/server-monitor-emojis.json` supaya render berikutnya tidak perlu API.
function sync(client) {
  if (syncPromise) return syncPromise;
  syncPromise = (async () => {
    const api = client?.application?.emojis;
    if (!api) return { ...tokens };

    let existing = null;
    try {
      existing = await api.fetch();
    } catch (error) {
      warn('gagal mengambil emoji aplikasi: ' + error.message);
    }

    // Tanpa daftar emoji yang ada, unggahan bisa menghasilkan duplikat (nama
    // emoji tidak unik di Discord). Lebih aman memakai cache dan mencoba lagi
    // pada start berikutnya.
    if (!existing) return { ...tokens };

    if (existing) {
      const found = {};
      for (const item of existing.values()) {
        if (!byName.has(item.name)) continue;
        const token = tokenFromEmoji(item);
        if (token) found[item.name] = token;
      }
      // Cache ditimpa hasil fetch: emoji yang sudah dihapus tidak boleh dipakai,
      // karena token basi membuat Discord menolak seluruh pesan (10014).
      tokens = found;
    }

    for (const def of DEFS) {
      if (tokens[def.name]) continue;
      let buffer;
      try {
        buffer = fs.readFileSync(path.join(ASSET_DIR, def.file));
      } catch (error) {
        warn(`aset ${def.file} tidak terbaca: ${error.message}`);
        continue;
      }
      if (buffer.length > MAX_BYTES) {
        warn(`aset ${def.file} lebih dari 256 KB, dilewati.`);
        continue;
      }
      try {
        const created = await api.create({ attachment: buffer, name: def.name });
        const token = tokenFromEmoji(created);
        if (token) tokens[def.name] = token;
      } catch (error) {
        warn(`gagal mengunggah ${def.name}: ${error.message}`);
      }
    }

    saveCache();
    return { ...tokens };
  })().finally(() => { syncPromise = null; });
  return syncPromise;
}

// Tes memakai ini supaya cache dan memo hasil sync tidak bocor antar kasus.
function reset() {
  tokens = loadCache();
  syncPromise = null;
  warned = false;
}

module.exports = { DEFS, ASSET_DIR, emoji, label, sync, reset, tokenFromEmoji, cacheFile: CACHE_FILE };
