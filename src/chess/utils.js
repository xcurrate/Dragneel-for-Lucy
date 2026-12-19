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
  if (!match) return { ok: false, error: 'Format langkah harus seperti `e2e4`, `e7e8q`, atau `Qf5`.' };
  const from = match[1];
  const to = match[2];
  if (from === to) return { ok: false, error: 'Kotak asal dan tujuan tidak boleh sama.' };
  return { ok: true, from, to, promotion: match[3] ? match[3].toLowerCase() : null };
}

// --- Notasi bidak (Qf5) ---------------------------------------------------
// Pemain boleh menyebut bidak + kotak tujuan, tanpa kotak asal: "Qf5", "Nbd2",
// "exd5", "e4", "e8=Q", "O-O". Semua bentuk ini diubah jadi {from,to} dengan
// mencari langkah legal yang cocok, jadi tetap satu jalur validasi dengan
// notasi koordinat.
const ALGEBRAIC_BODY = /^([a-h])?([1-8])?x?([a-h][1-8])(?:=?([qrbn]))?$/;

function parseAlgebraicBody(text) {
  const source = String(text || '');
  const match = ALGEBRAIC_BODY.exec(source.toLowerCase());
  if (!match) return null;
  return {
    file: match[1] || null,
    rank: match[2] || null,
    to: match[3],
    promotion: match[4] || null,
    capture: /x/i.test(source),
  };
}

// Satu token bisa punya dua arti: "b4" adalah pion ke b4, tapi juga bisa berarti
// uskup ke b4 kalau ditulis tanpa huruf besar. Tafsir pion dicoba terakhir
// karena itu yang paling sering dipakai.
function algebraicSpecs(token) {
  const text = String(token || '');
  const specs = [];
  const head = text[0];
  const rest = text.slice(1);
  if (head && /[KQRBN]/.test(head)) {
    const body = parseAlgebraicBody(rest);
    if (body) specs.push({ ...body, piece: head.toLowerCase() });
  } else if (head && /[kqrbn]/i.test(head) && text.length > 2) {
    const body = parseAlgebraicBody(rest);
    if (body) specs.push({ ...body, piece: head.toLowerCase() });
  }
  const pawn = parseAlgebraicBody(text);
  if (pawn) specs.push({ ...pawn, piece: 'p' });
  return specs;
}

function matchSpec(move, spec) {
  if (move.piece !== spec.piece) return false;
  if (move.to !== spec.to) return false;
  if (spec.file && move.from[0] !== spec.file) return false;
  if (spec.rank && move.from[1] !== spec.rank) return false;
  if (spec.capture && !move.captured) return false;
  if (spec.promotion && (move.promotion || '') !== spec.promotion) return false;
  return true;
}

function resolveAlgebraic(chess, value) {
  const raw = String(value == null ? '' : value).trim().replace(/\s+/g, '');
  if (!raw) return null;
  const clean = raw.replace(/[+#!?]+$/g, '');

  if (/^[o0]-[o0](?:-[o0])?$/i.test(clean)) {
    const long = clean.split('-').length > 2;
    const castling = chess.moves({ verbose: true }).filter(move => move.flags.includes(long ? 'q' : 'k'));
    if (castling.length === 1) {
      return { ok: true, from: castling[0].from, to: castling[0].to, promotion: null };
    }
    return { ok: false, error: 'Rokade tidak tersedia di posisi ini.' };
  }

  const specs = algebraicSpecs(clean.replace(/-/g, ''));
  if (!specs.length) return null;

  let ambiguous = null;
  for (const spec of specs) {
    const matches = chess.moves({ verbose: true }).filter(move => matchSpec(move, spec));
    if (matches.length === 1) {
      const [move] = matches;
      return { ok: true, from: move.from, to: move.to, promotion: move.promotion || null };
    }
    if (matches.length > 1) {
      // Satu-satunya keraguan yang aman ditebak: promosi tanpa huruf, mis. "e8".
      const sameTarget = matches.every(m => m.from === matches[0].from && m.to === matches[0].to);
      const queen = matches.find(m => m.promotion === 'q');
      if (sameTarget && queen) {
        return { ok: true, from: queen.from, to: queen.to, promotion: 'q' };
      }
      ambiguous = matches;
    }
  }

  if (ambiguous) {
    const options = [...new Set(ambiguous.map(m => m.from + m.to + (m.promotion || '')))].join(', ');
    return { ok: false, error: `Langkah \`${raw}\` ambigu. Pakai salah satu: ${options}.` };
  }
  return { ok: false, error: `Tidak ada langkah legal \`${raw}\` di posisi ini.` };
}

// Titik masuk tunggal untuk semua input langkah: koordinat dulu, lalu notasi
// bidak. Kalau keduanya gagal, pesan koordinat dipakai karena itu format utama.
function resolveMoveInput(chess, value) {
  const coordinate = parseMoveInput(value);
  if (coordinate.ok) return coordinate;
  return resolveAlgebraic(chess, value) || coordinate;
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
  resolveMoveInput,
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
