// Penyimpanan Dragneel Chess.
//
// Memakai SQLite yang sama dengan fitur lain (node:sqlite), tetapi file sendiri
// (`data/chess.db`) supaya skema catur tidak menyentuh tabel fitur lain.
// Semua status pertandingan yang penting ada di sini: posisi FEN, riwayat
// langkah, sisa waktu, dan status. Tidak ada state permainan yang hanya hidup
// di variabel JavaScript, sehingga bot bisa restart tanpa kehilangan game.

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { ELO } = require('./config');

let db = null;
let dbPath = null;

const UPDATABLE = new Set([
  'fen',
  'moves',
  'white_time',
  'black_time',
  'turn_started_at',
  'status',
  'result',
  'termination_reason',
  'channel_id',
  'message_id',
  'draw_offer_by',
  'finished_at',
]);

function paths() {
  const dir = path.resolve(process.cwd(), 'data');
  return { dir, dbFile: path.join(dir, 'chess.db') };
}

function getDb() {
  const { dir, dbFile } = paths();
  if (db && dbPath === dbFile) return db;
  if (db) { try { db.close(); } catch { /* ignore */ } db = null; }
  fs.mkdirSync(dir, { recursive: true });
  db = new DatabaseSync(dbFile);
  dbPath = dbFile;
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS chess_players (
      user_id TEXT PRIMARY KEY,
      elo INTEGER NOT NULL DEFAULT ${ELO.initial},
      wins INTEGER NOT NULL DEFAULT 0,
      losses INTEGER NOT NULL DEFAULT 0,
      draws INTEGER NOT NULL DEFAULT 0,
      games INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS chess_games (
      game_id TEXT PRIMARY KEY,
      mode TEXT NOT NULL,
      time_mode TEXT NOT NULL DEFAULT 'blitz',
      white_id TEXT NOT NULL,
      black_id TEXT NOT NULL,
      difficulty TEXT,
      fen TEXT NOT NULL,
      moves TEXT NOT NULL DEFAULT '[]',
      white_time INTEGER NOT NULL,
      black_time INTEGER NOT NULL,
      turn_started_at INTEGER,
      status TEXT NOT NULL,
      result TEXT,
      termination_reason TEXT,
      channel_id TEXT,
      message_id TEXT,
      draw_offer_by TEXT,
      created_at INTEGER NOT NULL,
      finished_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS chess_games_status ON chess_games (status);
    CREATE INDEX IF NOT EXISTS chess_games_white ON chess_games (white_id);
    CREATE INDEX IF NOT EXISTS chess_games_black ON chess_games (black_id);
  `);
  // Database lama belum punya kolom time_mode; tambahkan tanpa membuang data.
  const columns = db.prepare('PRAGMA table_info(chess_games)').all().map(column => column.name);
  if (!columns.includes('time_mode')) {
    db.exec("ALTER TABLE chess_games ADD COLUMN time_mode TEXT NOT NULL DEFAULT 'blitz'");
  }
  return db;
}

// Dipakai tes supaya tiap kasus mulai dari database kosong di direktori baru.
function close() {
  if (db) { try { db.close(); } catch { /* ignore */ } }
  db = null;
  dbPath = null;
}

function transaction(fn) {
  const conn = getDb();
  conn.exec('BEGIN IMMEDIATE');
  try {
    const value = fn(conn);
    conn.exec('COMMIT');
    return value;
  } catch (error) {
    try { conn.exec('ROLLBACK'); } catch { /* ignore */ }
    throw error;
  }
}

function ensurePlayer(userId, now = Date.now()) {
  const id = String(userId);
  const conn = getDb();
  const existing = conn.prepare('SELECT * FROM chess_players WHERE user_id = ?').get(id);
  if (existing) return existing;
  conn.prepare('INSERT INTO chess_players (user_id, elo, wins, losses, draws, games, created_at, updated_at) VALUES (?, ?, 0, 0, 0, 0, ?, ?)')
    .run(id, ELO.initial, now, now);
  return conn.prepare('SELECT * FROM chess_players WHERE user_id = ?').get(id);
}

function getPlayer(userId) {
  return getDb().prepare('SELECT * FROM chess_players WHERE user_id = ?').get(String(userId)) || null;
}

function leaderboard(limit = 10) {
  return getDb()
    .prepare('SELECT * FROM chess_players WHERE games > 0 ORDER BY elo DESC, wins DESC, games DESC, user_id ASC LIMIT ?')
    .all(Math.max(1, Math.trunc(limit)));
}

function rankOf(userId) {
  const row = getPlayer(userId);
  if (!row || !row.games) return null;
  const better = getDb()
    .prepare('SELECT COUNT(*) AS total FROM chess_players WHERE games > 0 AND (elo > ? OR (elo = ? AND wins > ?) OR (elo = ? AND wins = ? AND games > ?))')
    .get(row.elo, row.elo, row.wins, row.elo, row.wins, row.games);
  return Number(better.total) + 1;
}

// Pemeriksaan "satu pemain satu game aktif" dilakukan di dalam transaksi yang
// sama dengan INSERT. Dengan begitu dua permintaan yang datang hampir bersamaan
// tidak bisa sama-sama lolos hanya karena `assertFree` di manager sudah lewat.
function activeClash(conn, ids) {
  const players = ids.filter(id => id && id !== 'ai');
  if (!players.length) return null;
  const marks = players.map(() => '?').join(', ');
  return conn.prepare("SELECT game_id FROM chess_games WHERE status = 'active' AND (white_id IN (" + marks + ") OR black_id IN (" + marks + ")) LIMIT 1")
    .get(...players, ...players) || null;
}

function createGame(game) {
  return transaction(conn => {
    const clash = activeClash(conn, [game.white_id, game.black_id]);
    if (clash) throw new Error('Salah satu pemain sudah punya pertandingan aktif.');
    conn.prepare(`
      INSERT INTO chess_games (
        game_id, mode, time_mode, white_id, black_id, difficulty, fen, moves,
        white_time, black_time, turn_started_at, status, result,
        termination_reason, channel_id, message_id, draw_offer_by, created_at, finished_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, NULL, ?, NULL)
    `).run(
      game.game_id, game.mode, game.time_mode || 'blitz', game.white_id, game.black_id, game.difficulty || null,
      game.fen, game.moves || '[]', game.white_time, game.black_time,
      game.turn_started_at, game.status || 'active', game.channel_id || null,
      game.message_id || null, game.created_at
    );
    return conn.prepare('SELECT * FROM chess_games WHERE game_id = ?').get(game.game_id);
  });
}

function getGame(gameId) {
  return getDb().prepare('SELECT * FROM chess_games WHERE game_id = ?').get(String(gameId)) || null;
}

function updateGame(gameId, fields) {
  const entries = Object.entries(fields).filter(([key]) => UPDATABLE.has(key));
  if (!entries.length) return getGame(gameId);
  const assignments = entries.map(([key]) => key + ' = ?').join(', ');
  getDb().prepare('UPDATE chess_games SET ' + assignments + ' WHERE game_id = ?')
    .run(...entries.map(([, value]) => value), String(gameId));
  return getGame(gameId);
}

function listActiveGames() {
  return getDb().prepare("SELECT * FROM chess_games WHERE status = 'active' ORDER BY created_at ASC").all();
}

function activeGameForUser(userId) {
  const id = String(userId);
  return getDb()
    .prepare("SELECT * FROM chess_games WHERE status = 'active' AND (white_id = ? OR black_id = ?) ORDER BY created_at ASC LIMIT 1")
    .get(id, id) || null;
}

function listGamesForUser(userId, limit = 5, offset = 0) {
  const id = String(userId);
  return getDb()
    .prepare('SELECT * FROM chess_games WHERE white_id = ? OR black_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?')
    .all(id, id, Math.max(1, Math.trunc(limit)), Math.max(0, Math.trunc(offset)));
}

function countGamesForUser(userId, mode) {
  const id = String(userId);
  if (mode) {
    return Number(getDb().prepare('SELECT COUNT(*) AS total FROM chess_games WHERE mode = ? AND (white_id = ? OR black_id = ?)').get(mode, id, id).total);
  }
  return Number(getDb().prepare('SELECT COUNT(*) AS total FROM chess_games WHERE white_id = ? OR black_id = ?').get(id, id).total);
}

// Menutup pertandingan tepat satu kali. Guard `status = 'active'` di dalam
// transaksi membuat hasil kedua (mis. timeout yang balapan dengan resign)
// ditolak, sehingga rating tidak pernah dihitung dua kali.
function finishGame(gameId, options) {
  const { result, reason, whiteTime, blackTime, now = Date.now(), ratings } = options;
  return transaction(conn => {
    const game = conn.prepare('SELECT * FROM chess_games WHERE game_id = ?').get(String(gameId));
    if (!game || game.status !== 'active') return { applied: false, game };

    const changes = [];
    if (game.mode === 'pvp' && typeof ratings === 'function') {
      const white = ensurePlayer(game.white_id, now);
      const black = ensurePlayer(game.black_id, now);
      for (const change of ratings({ white, black, result }) || []) {
        if (!change || !change.userId) continue;
        const win = change.win ? 1 : 0;
        const loss = change.loss ? 1 : 0;
        const draw = change.draw ? 1 : 0;
        conn.prepare('UPDATE chess_players SET elo = ?, wins = wins + ?, losses = losses + ?, draws = draws + ?, games = games + 1, updated_at = ? WHERE user_id = ?')
          .run(change.elo, win, loss, draw, now, String(change.userId));
        changes.push(change);
      }
    }

    conn.prepare(`
      UPDATE chess_games SET status = 'finished', result = ?, termination_reason = ?,
        white_time = ?, black_time = ?, turn_started_at = NULL, draw_offer_by = NULL, finished_at = ?
      WHERE game_id = ?
    `).run(result, reason, Math.max(0, Math.trunc(whiteTime)), Math.max(0, Math.trunc(blackTime)), now, String(gameId));

    return {
      applied: true,
      game: conn.prepare('SELECT * FROM chess_games WHERE game_id = ?').get(String(gameId)),
      rating: changes,
    };
  });
}

module.exports = {
  paths,
  getDb,
  close,
  transaction,
  ensurePlayer,
  getPlayer,
  leaderboard,
  rankOf,
  createGame,
  getGame,
  updateGame,
  listActiveGames,
  activeGameForUser,
  listGamesForUser,
  countGamesForUser,
  finishGame,
};
