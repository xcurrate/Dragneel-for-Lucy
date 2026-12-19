// Jam pertandingan Dragneel Chess.
//
// Waktu tidak dihitung dengan mengurangi counter tiap detik. Yang disimpan hanya
// sisa waktu saat giliran mulai (`white_time`/`black_time` + `turn_started_at`),
// lalu sisa waktu dihitung saat dibutuhkan. Karena itu jam tetap benar setelah
// bot restart atau event loop tertahan.

const { TIMER, timeModeInfo } = require('./config');
const engine = require('./engine');

function sideToMove(game) {
  try {
    return engine.turnSide(engine.create(game.fen));
  } catch {
    return 'white';
  }
}

function isUnlimited(game) {
  return timeModeInfo(game?.time_mode).key === 'unlimited';
}

function remaining(game, side, now = Date.now()) {
  if (isUnlimited(game)) return null;
  const stored = Math.max(0, Number(side === 'white' ? game.white_time : game.black_time) || 0);
  if (!game || game.status !== 'active') return stored;
  if (sideToMove(game) !== side) return stored;
  if (!game.turn_started_at) return stored;
  return Math.max(0, stored - Math.max(0, now - Number(game.turn_started_at)));
}

function clocks(game, now = Date.now()) {
  if (isUnlimited(game)) return { white: null, black: null, turn: sideToMove(game) };
  return {
    white: remaining(game, 'white', now),
    black: remaining(game, 'black', now),
    turn: sideToMove(game),
  };
}

// Dipanggil setelah langkah legal: potong waktu pemain yang baru bergerak lalu
// mulai jam pemain berikutnya dari `now`.
function afterMove(game, moverSide, now = Date.now()) {
  if (isUnlimited(game)) return { turn_started_at: now };
  const key = moverSide === 'white' ? 'white_time' : 'black_time';
  const left = Math.max(0, remaining(game, moverSide, now) + timeModeInfo(game.time_mode).incrementMs);
  return { [key]: left, turn_started_at: now };
}

function isExpired(game, now = Date.now()) {
  if (!game || game.status !== 'active' || isUnlimited(game)) return false;
  return remaining(game, sideToMove(game), now) <= 0;
}

// Timeout: kalau pihak yang kehabisan waktu tidak punya materi untuk skakmat,
// hasilnya draw (aturan FIDE), bukan kalah.
function timeoutOutcome(game) {
  const chess = engine.create(game.fen);
  const flagged = engine.turnSide(chess);
  if (engine.insufficientMaterial(chess)) return { result: 'draw', reason: 'timeout-insufficient' };
  return { result: flagged === 'white' ? 'black' : 'white', reason: 'timeout' };
}

let handle = null;

function start(onTick, intervalMs = TIMER.tickMs) {
  stop();
  handle = setInterval(() => {
    try { Promise.resolve(onTick()).catch(() => {}); } catch { /* tick gagal tidak boleh mematikan bot */ }
  }, intervalMs);
  handle.unref?.();
  return handle;
}

function stop() {
  if (handle) clearInterval(handle);
  handle = null;
}

module.exports = {
  isUnlimited,
  sideToMove,
  remaining,
  clocks,
  afterMove,
  isExpired,
  timeoutOutcome,
  start,
  stop,
};
