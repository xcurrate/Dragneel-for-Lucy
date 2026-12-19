// Helper kecil untuk Dragneel Chess: format jam, parsing input langkah,
// pembuatan ID, dan konversi hasil pertandingan ke teks Indonesia.

const crypto = require('node:crypto');

const MOVE_INPUT = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/i;

function newId(bytes = 8) {
  return crypto.randomBytes(bytes).toString('hex');
}

// Sisa waktu selalu ditampilkan sebagai mm:ss; detik dibulatkan ke atas supaya
// pemain tidak melihat 00:00 selama masih ada sisa milidetik.
function clockText(ms) {
  return ms == null ? '∞' : formatClock(ms);
}

function timeModeLabel(game) {
  return game?.time_mode === 'unlimited' ? 'Tanpa batas' : '10+0';
}

function formatClock(ms) {
  const safe = Math.max(0, Number(ms) || 0);
  const totalSeconds = Math.ceil(safe / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return String(minutes).padStart(2, '0') + ':' + String(seconds).padStart(2, '0');
}

// Menerima "e2e4", "e7e8q", atau "e2 e4" (spasi diabaikan).
function parseMoveInput(value) {
  const raw = String(value == null ? '' : value).toLowerCase().replace(/\s+/g, '');
  const match = raw.match(MOVE_INPUT);
  if (!match) return { ok: false, error: 'Format langkah harus seperti `e2e4` atau `e7e8q`.' };
  const from = match[1];
  const to = match[2];
  if (from === to) return { ok: false, error: 'Kotak asal dan tujuan tidak boleh sama.' };
  return { ok: true, from, to, promotion: match[3] ? match[3].toLowerCase() : null };
}

function sideOf(game, userId) {
  const id = String(userId || '');
  if (!id) return null;
  if (game.white_id === id) return 'white';
  if (game.black_id === id) return 'black';
  return null;
}

function opposite(side) {
  return side === 'white' ? 'black' : 'white';
}

function userIdOf(game, side) {
  return side === 'white' ? game.white_id : game.black_id;
}

function timeField(side) {
  return side === 'white' ? 'white_time' : 'black_time';
}

const REASON_TEXT = {
  checkmate: 'skakmat',
  resign: 'menyerah',
  timeout: 'waktu habis',
  'timeout-insufficient': 'waktu habis (materi tidak cukup untuk skakmat)',
  stalemate: 'stalemate',
  insufficient: 'materi tidak cukup',
  threefold: 'pengulangan tiga kali',
  'fifty-move': 'aturan 50 langkah',
  agreement: 'kesepakatan draw',
  draw: 'draw',
  abandoned: 'ditinggalkan',
};

function reasonText(reason) {
  return REASON_TEXT[reason] || reason || '-';
}

function resultText(game) {
  if (!game || game.status !== 'finished') return 'Pertandingan masih berjalan.';
  if (game.result === 'draw') return 'Draw (' + reasonText(game.termination_reason) + ')';
  const winnerId = game.result === 'white' ? game.white_id : game.black_id;
  const winner = winnerId === 'ai' ? '**Stockfish**' : '<@' + winnerId + '>';
  return winner + ' menang (' + reasonText(game.termination_reason) + ')';
}

// Nama pemain untuk embed: mention bila masih di server, kalau tidak pakai ID.
function mention(userId) {
  return userId ? '<@' + userId + '>' : '-';
}

function truncate(value, max) {
  const text = String(value == null ? '' : value);
  return text.length > max ? text.slice(0, max - 1) + '…' : text;
}

function toInt(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.trunc(number) : fallback;
}

module.exports = {
  newId,
  formatClock,
  clockText,
  timeModeLabel,
  parseMoveInput,
  sideOf,
  opposite,
  userIdOf,
  timeField,
  reasonText,
  resultText,
  mention,
  truncate,
  toInt,
};
