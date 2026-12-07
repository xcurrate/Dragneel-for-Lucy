// Leaderboard Memory Sequence (solo level & race wins).
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

let db = null;
let dbPath = null;

function paths() {
  const dir = path.resolve(process.cwd(), 'data');
  return { dir, dbFile: path.join(dir, 'sequence.db') };
}

function getDb() {
  const { dir, dbFile } = paths();
  if (db && dbPath === dbFile) return db;
  if (db) { try { db.close(); } catch {} db = null; }
  fs.mkdirSync(dir, { recursive: true });
  db = new DatabaseSync(dbFile);
  dbPath = dbFile;
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS sequence_scores (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      name TEXT,
      mode TEXT NOT NULL,
      best_level INTEGER NOT NULL DEFAULT 0,
      wins INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (guild_id, user_id, mode)
    );
  `);
  return db;
}

function recordBest({ guildId, userId, name, mode, level = 0, win = false }) {
  if (!guildId || !userId || !mode) return;
  getDb().prepare(`
    INSERT INTO sequence_scores (guild_id, user_id, name, mode, best_level, wins, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(guild_id, user_id, mode) DO UPDATE SET
      name = COALESCE(excluded.name, sequence_scores.name),
      best_level = MAX(sequence_scores.best_level, excluded.best_level),
      wins = sequence_scores.wins + excluded.wins,
      updated_at = excluded.updated_at
  `).run(String(guildId), String(userId), name || null, mode, Number(level) || 0, win ? 1 : 0, Date.now());
}

function leaderboard(guildId, mode, limit = 10) {
  return getDb().prepare(`
    SELECT user_id, name, best_level, wins
    FROM sequence_scores
    WHERE guild_id = ? AND mode = ?
    ORDER BY best_level DESC, wins DESC, updated_at ASC
    LIMIT ?
  `).all(String(guildId), mode, Number(limit) || 10);
}

module.exports = { getDb, recordBest, leaderboard };
