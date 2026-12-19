// Lifecycle pertandingan Dragneel Chess.
//
// Semua perubahan state satu pertandingan dilewatkan `withGameLock` supaya klik
// tombol ganda atau modal yang dikirim bersamaan tidak menghasilkan dua langkah.
// Hasil akhir ditulis lewat database.finishGame yang punya guard status, jadi
// rating tidak mungkin dihitung dua kali.

const { CHALLENGE, DIFFICULTIES, DEFAULT_TIME_MODE, resolveTimeMode, timeModeInfo } = require('./config');
const engine = require('./engine');
const timer = require('./timer');
const ai = require('./ai');
const database = require('./database');
const ranking = require('./ranking');
const utils = require('./utils');

// Lawan AI memakai id tetap; PvE tidak pernah masuk perhitungan ELO.
const AI_ID = 'ai';
const AI_NAME = 'Stockfish';

class ChessError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ChessError';
  }
}

const challenges = new Map();
const locks = new Map();
let notifier = null;

function setNotifier(fn) {
  notifier = typeof fn === 'function' ? fn : null;
}

async function notify(payload) {
  if (!notifier) return;
  try { await notifier(payload); } catch { /* notifikasi gagal tidak boleh membatalkan hasil */ }
}

function withGameLock(gameId, fn) {
  const key = String(gameId);
  const previous = locks.get(key) || Promise.resolve();
  const result = previous.then(fn, fn);
  const tail = result.then(() => {}, () => {});
  locks.set(key, tail);
  tail.then(() => { if (locks.get(key) === tail) locks.delete(key); });
  return result;
}

function assertFree(userId) {
  const active = database.activeGameForUser(userId);
  if (active) {
    throw new ChessError('Kamu masih punya pertandingan aktif (<#' + (active.channel_id || '-') + '>). Selesaikan dulu sebelum memulai yang baru.');
  }
}

function resolveColor(requested, seed) {
  if (requested === 'white' || requested === 'black') return requested;
  const random = typeof seed === 'number' ? seed : Math.random();
  return random < 0.5 ? 'white' : 'black';
}

function pruneChallenges(now = Date.now()) {
  const expired = [];
  for (const [id, challenge] of challenges) {
    if (challenge.expiresAt <= now) {
      challenges.delete(id);
      expired.push(challenge);
    }
  }
  return expired;
}

function createChallenge({ challengerId, opponentId, color = 'random', timeMode, guildId, channelId, messageId, now = Date.now() }) {
  const challenger = String(challengerId || '');
  const opponent = String(opponentId || '');
  if (!challenger || !opponent) throw new ChessError('Pemain tantangan tidak valid.');
  if (challenger === opponent) throw new ChessError('Kamu tidak bisa menantang dirimu sendiri.');
  assertFree(challenger);
  assertFree(opponent);
  if (color !== 'white' && color !== 'black' && color !== 'random') throw new ChessError('Pilihan warna tidak dikenal.');
  if (timeMode && !resolveTimeMode(timeMode)) throw new ChessError('Mode waktu tidak dikenal.');

  const challenge = {
    id: utils.newId(6),
    challengerId: challenger,
    opponentId: opponent,
    color,
    timeMode: resolveTimeMode(timeMode) || DEFAULT_TIME_MODE,
    guildId: guildId || null,
    channelId: channelId || null,
    messageId: messageId || null,
    createdAt: now,
    expiresAt: now + CHALLENGE.ttlMs,
  };
  challenges.set(challenge.id, challenge);
  return challenge;
}

function getChallenge(id) {
  const challenge = challenges.get(String(id));
  if (!challenge) return null;
  if (challenge.expiresAt <= Date.now()) {
    challenges.delete(challenge.id);
    return null;
  }
  return challenge;
}

function listChallenges() {
  return [...challenges.values()];
}

function declineChallenge(id, userId) {
  const challenge = getChallenge(id);
  if (!challenge) throw new ChessError('Tantangan sudah kedaluwarsa atau tidak ditemukan.');
  if (challenge.opponentId !== String(userId)) throw new ChessError('Hanya pemain yang ditantang yang bisa menolak tantangan ini.');
  challenges.delete(challenge.id);
  return challenge;
}

function newGameRow({ mode, whiteId, blackId, difficulty, timeMode, now }) {
  const time = timeModeInfo(timeMode);
  const initial = time.initialMs || 0;
  return {
    game_id: utils.newId(8),
    mode,
    time_mode: time.key,
    white_id: whiteId,
    black_id: blackId,
    difficulty: difficulty || null,
    fen: engine.create().fen(),
    moves: '[]',
    white_time: initial,
    black_time: initial,
    turn_started_at: now,
    status: 'active',
    created_at: now,
  };
}

function acceptChallenge(id, userId, { channelId, now = Date.now() } = {}) {
  const challenge = getChallenge(id);
  if (!challenge) throw new ChessError('Tantangan sudah kedaluwarsa atau tidak ditemukan.');
  if (challenge.opponentId !== String(userId)) throw new ChessError('Hanya pemain yang ditantang yang bisa menerima tantangan ini.');
  assertFree(challenge.challengerId);
  assertFree(challenge.opponentId);

  const color = resolveColor(challenge.color);
  const whiteId = color === 'white' ? challenge.challengerId : challenge.opponentId;
  const blackId = color === 'white' ? challenge.opponentId : challenge.challengerId;
  const game = database.createGame(newGameRow({ mode: 'pvp', whiteId, blackId, timeMode: challenge.timeMode, now }));
  challenges.delete(challenge.id);
  const withChannel = channelId ? database.updateGame(game.game_id, { channel_id: String(channelId) }) : game;
  return { game: withChannel, challenge };
}

function createPve({ userId, difficulty = 'medium', color = 'white', timeMode, channelId, now = Date.now() }) {
  const id = String(userId || '');
  if (!id) throw new ChessError('Pemain tidak valid.');
  if (!DIFFICULTIES[difficulty]) throw new ChessError('Tingkat kesulitan tidak dikenal.');
  if (color !== 'white' && color !== 'black') throw new ChessError('Pilih warna putih atau hitam.');
  if (timeMode && !resolveTimeMode(timeMode)) throw new ChessError('Mode waktu tidak dikenal.');
  assertFree(id);

  const whiteId = color === 'white' ? id : AI_ID;
  const blackId = color === 'white' ? AI_ID : id;
  const game = database.createGame(newGameRow({
    mode: 'pve', whiteId, blackId, difficulty, timeMode: resolveTimeMode(timeMode) || DEFAULT_TIME_MODE, now,
  }));
  return channelId ? database.updateGame(game.game_id, { channel_id: String(channelId) }) : game;
}

// Posisi dibangun ulang dari daftar langkah, bukan hanya dari FEN: pengulangan
// tiga kali (threefold) butuh riwayat posisi yang tidak tersimpan di FEN.
function loadChess(game) {
  return engine.restore(parseMoves(game.moves)) || engine.create(game.fen);
}

function parseMoves(raw) {
  try {
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function makeMove(gameId, userId, rawInput, { now = Date.now() } = {}) {
  return withGameLock(gameId, async () => {
    const game = database.getGame(gameId);
    if (!game) throw new ChessError('Pertandingan tidak ditemukan.');
    if (game.status !== 'active') throw new ChessError('Pertandingan ini sudah selesai.');
    if (game.mode === 'pve' && String(userId) === AI_ID) throw new ChessError('Giliran AI diproses otomatis.');

    const side = utils.sideOf(game, userId);
    if (!side) throw new ChessError('Kamu bukan pemain di pertandingan ini.');

    const chess = loadChess(game);
    const toMove = engine.turnSide(chess);
    if (toMove !== side) throw new ChessError('Sekarang giliran ' + (toMove === 'white' ? 'Putih' : 'Hitam') + '.');

    // String bisa berupa koordinat ("e2e4") atau notasi bidak ("Qf5"); keduanya
    // diselesaikan di satu tempat supaya prefix, modal, dan tombol sama-sama dapat.
    const input = typeof rawInput === 'string' ? utils.resolveMoveInput(chess, rawInput) : rawInput;
    if (!input || !input.ok) throw new ChessError(input?.error || 'Format langkah tidak valid.');

    const applied = engine.applyMove(chess, input);
    if (!applied.ok) throw new ChessError(applied.error);

    const moves = parseMoves(game.moves);
    moves.push(engine.record(applied.move));
    const clockFields = timer.afterMove(game, side, now);
    const updated = database.updateGame(game.game_id, {
      fen: chess.fen(),
      moves: JSON.stringify(moves),
      ...clockFields,
    });

    const outcome = engine.outcome(chess);
    if (outcome.over) {
      const done = await finishLocked(updated, outcome, now);
      return { game: done.game, move: applied.move, finished: true, rating: done.rating };
    }
    return { game: updated, move: applied.move, finished: false };
  });
}

// Dipanggil dari dalam lock yang sudah dipegang, jadi tidak boleh mengunci ulang.
async function finishLocked(game, outcome, now) {
  const clocks = timer.clocks(game, now);
  const done = database.finishGame(game.game_id, {
    result: outcome.result,
    reason: outcome.reason,
    whiteTime: clocks.white,
    blackTime: clocks.black,
    now,
    ratings: ranking.ratingUpdates,
  });
  if (done.applied) await notify(done);
  return done;
}

async function resign(gameId, userId, { now = Date.now() } = {}) {
  return withGameLock(gameId, async () => {
    const game = database.getGame(gameId);
    if (!game) throw new ChessError('Pertandingan tidak ditemukan.');
    if (game.status !== 'active') throw new ChessError('Pertandingan ini sudah selesai.');
    const side = utils.sideOf(game, userId);
    if (!side) throw new ChessError('Kamu bukan pemain di pertandingan ini.');
    const done = await finishLocked(game, { result: utils.opposite(side), reason: 'resign' }, now);
    return done;
  });
}

async function offerDraw(gameId, userId, { now = Date.now() } = {}) {
  return withGameLock(gameId, () => {
    const game = database.getGame(gameId);
    if (!game) throw new ChessError('Pertandingan tidak ditemukan.');
    if (game.status !== 'active') throw new ChessError('Pertandingan ini sudah selesai.');
    const side = utils.sideOf(game, userId);
    if (!side) throw new ChessError('Kamu bukan pemain di pertandingan ini.');
    if (game.mode === 'pve') throw new ChessError('Draw harus disepakati dua pemain; mode PvE tidak punya lawan manusia.');
    if (game.draw_offer_by === String(userId)) throw new ChessError('Kamu sudah menawarkan draw. Tunggu jawaban lawan.');
    return database.updateGame(game.game_id, { draw_offer_by: String(userId), turn_started_at: game.turn_started_at || now });
  });
}

async function acceptDraw(gameId, userId, { now = Date.now() } = {}) {
  return withGameLock(gameId, async () => {
    const game = database.getGame(gameId);
    if (!game) throw new ChessError('Pertandingan tidak ditemukan.');
    if (game.status !== 'active') throw new ChessError('Pertandingan ini sudah selesai.');
    const side = utils.sideOf(game, userId);
    if (!side) throw new ChessError('Kamu bukan pemain di pertandingan ini.');
    if (!game.draw_offer_by) throw new ChessError('Belum ada tawaran draw.');
    if (game.draw_offer_by === String(userId)) throw new ChessError('Kamu tidak bisa menerima tawaran drawmu sendiri.');
    const done = await finishLocked(game, { result: 'draw', reason: 'agreement' }, now);
    return done;
  });
}

async function declineDraw(gameId, userId, { now = Date.now() } = {}) {
  return withGameLock(gameId, () => {
    const game = database.getGame(gameId);
    if (!game) throw new ChessError('Pertandingan tidak ditemukan.');
    if (game.status !== 'active') throw new ChessError('Pertandingan ini sudah selesai.');
    const side = utils.sideOf(game, userId);
    if (!side) throw new ChessError('Kamu bukan pemain di pertandingan ini.');
    if (!game.draw_offer_by || game.draw_offer_by === String(userId)) throw new ChessError('Tidak ada tawaran draw dari lawan.');
    return database.updateGame(game.game_id, { draw_offer_by: null, turn_started_at: game.turn_started_at || now });
  });
}

function aiSide(game) {
  return game.white_id === AI_ID ? 'white' : 'black';
}

function humanId(game) {
  return game.white_id === AI_ID ? game.black_id : game.white_id;
}

// Jalankan langkah Stockfish kalau memang giliran AI. Kegagalan engine
// diselesaikan sebagai kemenangan pemain supaya game tidak menggantung.
async function playAiTurn(gameId, { now = Date.now() } = {}) {
  return withGameLock(gameId, async () => {
    const game = database.getGame(gameId);
    if (!game || game.status !== 'active' || game.mode !== 'pve') return { game, skipped: true };

    const side = aiSide(game);
    const chess = loadChess(game);
    if (engine.turnSide(chess) !== side) return { game, skipped: true };

    let best;
    try {
      best = await ai.bestMove(chess.fen(), game.difficulty || 'medium');
    } catch (error) {
      const done = await finishLocked(game, { result: utils.opposite(side), reason: 'ai-error' }, now);
      return { game: done.game, finished: true, error, rating: done.rating };
    }

    const applied = engine.applyMove(chess, best);
    if (!applied.ok) {
      const done = await finishLocked(game, { result: utils.opposite(side), reason: 'ai-error' }, now);
      return { game: done.game, finished: true, error: new Error(applied.error), rating: done.rating };
    }

    const moves = parseMoves(game.moves);
    moves.push(engine.record(applied.move));
    const clockFields = timer.afterMove(game, side, now);
    const updated = database.updateGame(game.game_id, {
      fen: chess.fen(),
      moves: JSON.stringify(moves),
      ...clockFields,
    });

    const outcome = engine.outcome(chess);
    if (outcome.over) {
      const done = await finishLocked(updated, outcome, now);
      return { game: done.game, move: applied.move, finished: true, rating: done.rating };
    }
    const done = { applied: true, game: updated, rating: [] };
    await notify(done);
    return { game: updated, move: applied.move, finished: false };
  });
}

// Timeout dicek dua kali: sekali saat menyaring daftar game (murah), sekali lagi
// di dalam lock. Pengecekan kedua mencegah timeout palsu kalau giliran baru saja
// berpindah di antara pembacaan daftar dan pengambilan lock.
function timeout(gameId, now = Date.now()) {
  return withGameLock(gameId, async () => {
    const game = database.getGame(gameId);
    if (!game || game.status !== 'active') return { applied: false, game };
    if (!timer.isExpired(game, now)) return { applied: false, game, stillRunning: true };
    const outcome = timer.timeoutOutcome(game);
    const done = await finishLocked(game, outcome, now);
    return done;
  });
}

async function tick(now = Date.now()) {
  pruneChallenges(now);
  const finished = [];
  for (const game of database.listActiveGames()) {
    if (!timer.isExpired(game, now)) continue;
    const done = await timeout(game.game_id, now);
    if (done.applied) finished.push(done);
  }
  return finished;
}

// Setelah restart: pertandingan yang waktunya sudah habis diselesaikan, dan
// giliran AI yang tertunda dijalankan lagi.
async function recover({ now = Date.now() } = {}) {
  const recovered = [];
  for (const game of database.listActiveGames()) {
    if (timer.isExpired(game, now)) {
      const done = await timeout(game.game_id, now);
      if (done.applied) recovered.push({ game: done.game, timeout: true });
      continue;
    }
    recovered.push({ game, timeout: false });
    if (game.mode === 'pve') {
      const chess = loadChess(game);
      if (engine.turnSide(chess) === aiSide(game)) {
        playAiTurn(game.game_id).catch(() => {});
      }
    }
  }
  return recovered;
}

function lastMove(game) {
  const moves = parseMoves(game.moves);
  if (!moves.length) return null;
  const last = moves[moves.length - 1];
  return { from: last.f, to: last.t };
}

function activeGame(userId) {
  return database.activeGameForUser(userId);
}

module.exports = {
  AI_ID,
  AI_NAME,
  ChessError,
  setNotifier,
  withGameLock,
  createChallenge,
  getChallenge,
  listChallenges,
  declineChallenge,
  acceptChallenge,
  createPve,
  makeMove,
  resign,
  offerDraw,
  acceptDraw,
  declineDraw,
  playAiTurn,
  timeout,
  tick,
  recover,
  activeGame,
  aiSide,
  humanId,
  parseMoves,
  lastMove,
  resolveColor,
  pruneChallenges,
};
