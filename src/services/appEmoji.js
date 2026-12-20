// Emoji kustom aplikasi bot (bukan emoji server) untuk catur, Family 100, dan
// halaman help.
//
// Pola kerjanya sama dengan `serverMonitorEmoji`: aset PNG diunggah ke emoji
// aplikasi saat start, token `<:nama:id>`-nya di-cache, dan pemakaian di kode
// cukup `appEmoji.emoji('chess_pawn', '♟️')`. Argumen kedua adalah fallback
// unicode supaya tampilan tetap wajar kalau unggahan gagal.
const fs = require('node:fs');
const path = require('node:path');

const ASSET_ROOT = path.join(__dirname, '..', '..', 'assets');
const MAX_BYTES = 256 * 1024;

// `key` sama dengan nama emoji Discord: 2-32 karakter, hanya a-z0-9_.
const APP_KEYS = [
  'ui_ok', 'ui_no', 'ui_warn',
  'chess_pawn', 'chess_white', 'chess_black', 'chess_clock', 'chess_swords',
  'chess_draw', 'chess_flag', 'chess_bot', 'chess_scroll',
  'ui_trophy', 'ui_chart', 'ui_clipboard', 'ui_flame', 'ui_paw', 'ui_gamepad',
  'ui_chat', 'ui_wrench', 'ui_gear', 'ui_user', 'ui_note', 'ui_target',
  'ui_slider', 'ui_refresh', 'ui_book', 'ui_gift', 'ui_calc', 'ui_dice',
  'f100_clue', 'f100_slot', 'f100_found', 'f100_gold', 'f100_silver', 'f100_bronze',
];

function parseToken(token) {
  const match = /^<(a?):(\w+):(\d+)>$/.exec(String(token ?? ''));
  if (!match) return null;
  return { animated: match[1] === 'a', name: match[2], id: match[3] };
}

function tokenFromEmoji(emoji) {
  if (!emoji) return null;
  const viaString = typeof emoji.toString === 'function' ? emoji.toString() : '';
  if (parseToken(viaString)) return viaString;
  if (emoji.id && emoji.name) return `<${emoji.animated ? 'a' : ''}:${emoji.name}:${emoji.id}>`;
  return null;
}

// Satu set emoji = satu folder aset + satu file cache. Dipakai `appEmoji`
// (catur, Family 100, help) dan `serverMonitorEmoji` (laporan server).
function createEmojiSet({ tag, keys, defs: explicitDefs, assetDir, cacheFile }) {
  const defs = explicitDefs || keys.map(key => ({ key, name: key, file: key + '.png' }));
  const byKey = new Map(defs.map(def => [def.key, def]));
  const byName = new Map(defs.map(def => [def.name, def]));
  const cachePath = () => (typeof cacheFile === 'function' ? cacheFile() : cacheFile);

  let tokens = loadCache();
  let syncPromise = null;
  let warned = false;

  function loadCache() {
    try {
      const raw = JSON.parse(fs.readFileSync(cachePath(), 'utf8'));
      const out = {};
      for (const [name, token] of Object.entries(raw || {})) {
        if (!byName.has(name) || !parseToken(token)) continue;
        out[name] = token;
      }
      return out;
    } catch {
      return {};
    }
  }

  function saveCache() {
    try {
      const file = cachePath();
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(tokens, null, 2) + '\n');
    } catch (error) {
      console.warn(`[${tag}] simpan cache: ${error.message}`);
    }
  }

  function warn(message) {
    if (warned) return;
    warned = true;
    console.warn(`[${tag}] ${message}`);
  }

  // Token siap pakai, atau fallback (unicode) bila emoji belum terpasang.
  function emoji(key, fallback = '') {
    const def = byKey.get(key);
    return (def && tokens[def.name]) || fallback;
  }

  // Medali peringkat 1-3 untuk semua leaderboard. Memakai emoji `f100_*` yang
  // sudah ada supaya tidak ada unggahan duplikat dengan fungsi yang sama.
  const MEDAL_KEYS = [['f100_gold', '🥇'], ['f100_silver', '🥈'], ['f100_bronze', '🥉']];

  function medal(rank) {
    const entry = MEDAL_KEYS[Number(rank) - 1];
    return entry ? emoji(entry[0], entry[1]) : '';
  }

  // `fallback` hanya emoji pengganti (mis. '🐉'), bukan seluruh teks.
  function label(key, text, fallback = '') {
    const icon = emoji(key, fallback);
    return icon ? `${icon} ${text}` : String(text);
  }

  // Untuk tombol dan opsi select menu: token string maupun unicode sama-sama
  // diterima discord.js, jadi `emoji()` sudah cukup.
  const object = (key, fallback = '') => emoji(key, fallback);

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
      // emoji tidak unik di Discord). Pakai cache, coba lagi pada start berikutnya.
      if (!existing) return { ...tokens };

      const found = {};
      for (const item of existing.values()) {
        if (!byName.has(item.name)) continue;
        const token = tokenFromEmoji(item);
        if (token) found[item.name] = token;
      }
      // Cache ditimpa hasil fetch: token basi (emoji sudah dihapus) membuat
      // Discord menolak seluruh pesan (10014).
      tokens = found;

      for (const def of defs) {
        if (tokens[def.name]) continue;
        let buffer;
        try {
          buffer = fs.readFileSync(path.join(assetDir, def.file));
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

  function reset() {
    tokens = loadCache();
    syncPromise = null;
    warned = false;
  }

  return {
    DEFS: defs,
    ASSET_DIR: assetDir,
    cacheFile: cachePath,
    emoji,
    medal,
    label,
    object,
    sync,
    reset,
  };
}

const appEmoji = createEmojiSet({
  tag: 'AppEmoji',
  keys: APP_KEYS,
  assetDir: path.join(ASSET_ROOT, 'app-emojis'),
  cacheFile: () => path.join(process.cwd(), 'data', 'app-emojis.json'),
});

module.exports = { appEmoji, createEmojiSet, parseToken, tokenFromEmoji, APP_KEYS };
