// Pembungkus tipis chess.js. Semua aturan catur (legal move, castling, en
// passant, promosi, threefold, 50 langkah, materi tidak cukup) tetap milik
// library; modul ini hanya menyeragamkan bentuk data untuk manager/renderer.

const { Chess } = require('chess.js');

const SQUARE = /^[a-h][1-8]$/;

function create(fen) {
  return fen ? new Chess(fen) : new Chess();
}

// Riwayat disimpan sebagai daftar objek { f, t, p, san } agar bisa direkonstruksi
// tanpa bergantung pada PGN (dan tanpa menyimpan FEN di tiap langkah).
function record(move) {
  return { f: move.from, t: move.to, p: move.promotion || null, san: move.san };
}

// Bangun ulang posisi dari daftar langkah. Kalau ada langkah yang tidak valid
// (mis. data lama/rusak), kembalikan null supaya pemanggil bisa menandai game
// sebagai rusak alih-alih menebak posisi.
function restore(moves) {
  const game = new Chess();
  for (const item of Array.isArray(moves) ? moves : []) {
    try {
      game.move({ from: item.f, to: item.t, promotion: item.p || undefined });
    } catch {
      return null;
    }
  }
  return game;
}

function applyMove(game, input) {
  try {
    const move = game.move({ from: input.from, to: input.to, promotion: input.promotion || undefined });
    return { ok: true, move };
  } catch {
    return { ok: false, error: 'Langkah tidak legal untuk posisi sekarang.' };
  }
}

function turnSide(game) {
  return game.turn() === 'w' ? 'white' : 'black';
}

function inCheck(game) {
  return game.inCheck();
}

function kingSquare(game, color) {
  const wanted = color === 'white' ? 'w' : 'b';
  for (const row of game.board()) {
    for (const cell of row) {
      if (cell && cell.type === 'k' && cell.color === wanted) return cell.square;
    }
  }
  return null;
}

function legalTargets(game, square) {
  if (!SQUARE.test(String(square || ''))) return [];
  const moves = game.moves({ square, verbose: true });
  return [...new Set(moves.map(move => move.to))];
}

// Hasil akhir menurut aturan catur. Urutan penting: skakmat diperiksa lebih dulu
// supaya posisi skakmat tidak dilaporkan sebagai draw oleh isDraw().
function outcome(game) {
  if (game.isCheckmate()) return { over: true, result: game.turn() === 'w' ? 'black' : 'white', reason: 'checkmate' };
  if (game.isStalemate()) return { over: true, result: 'draw', reason: 'stalemate' };
  if (game.isInsufficientMaterial()) return { over: true, result: 'draw', reason: 'insufficient' };
  if (game.isThreefoldRepetition()) return { over: true, result: 'draw', reason: 'threefold' };
  if (game.isDrawByFiftyMoves()) return { over: true, result: 'draw', reason: 'fifty-move' };
  if (game.isDraw()) return { over: true, result: 'draw', reason: 'draw' };
  return { over: false, result: null, reason: null };
}

function insufficientMaterial(game) {
  return game.isInsufficientMaterial();
}

module.exports = {
  create,
  restore,
  record,
  applyMove,
  turnSide,
  inCheck,
  kingSquare,
  legalTargets,
  outcome,
  insufficientMaterial,
};
