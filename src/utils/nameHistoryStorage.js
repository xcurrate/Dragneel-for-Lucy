// Riwayat nama per server: username (handle) dan nama server (displayName).
// Discord tidak punya API riwayat; data direkam sejak fitur ini aktif.
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

let db = null;
let dbPath = null;
const lastCache = new Map();

function paths() {
  const dir = path.resolve(process.cwd(), 'data');
  return { dir, dbFile: path.join(dir, 'name-history.db') };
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
    CREATE TABLE IF NOT EXISTS name_history (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      type TEXT NOT NULL,
      value TEXT NOT NULL,
      first_seen INTEGER NOT NULL,
      last_seen INTEGER NOT NULL,
      PRIMARY KEY (guild_id, user_id, type, value)
    );
    CREATE INDEX IF NOT EXISTS idx_name_history_user
      ON name_history (guild_id, user_id, first_seen);
  `);
  return db;
}

function normalizeName(value) {
  return String(value ?? '').trim().replace(/\s+/g, ' ').slice(0, 100);
}

function recordName(guildId, userId, type, value, now = Date.now()) {
  if (!guildId || !userId || !['username', 'server'].includes(type)) return false;
  const name = normalizeName(value);
  if (!name) return false;
  const key = guildId + ':' + userId + ':' + type;
  if (lastCache.get(key) === name) return false;
  const database = getDb();
  const latest = database.prepare(
    'SELECT value FROM name_history WHERE guild_id = ? AND user_id = ? AND type = ? ORDER BY last_seen DESC LIMIT 1'
  ).get(guildId, userId, type);
  if (latest && latest.value === name) {
    database.prepare(
      'UPDATE name_history SET last_seen = ? WHERE guild_id = ? AND user_id = ? AND type = ? AND value = ?'
    ).run(now, guildId, userId, type, name);
  } else {
    database.prepare(`
      INSERT INTO name_history (guild_id, user_id, type, value, first_seen, last_seen)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(guild_id, user_id, type, value) DO UPDATE SET last_seen = excluded.last_seen
    `).run(guildId, userId, type, name, now, now);
  }
  lastCache.set(key, name);
  return true;
}

function recordMessage(message) {
  if (!message?.guildId || message.author?.bot) return;
  const userId = message.author?.id;
  if (!userId) return;
  recordName(message.guildId, userId, 'username', message.author.username);
  recordName(message.guildId, userId, 'server', message.member?.displayName || message.author.username);
}

function getHistory(guildId, userId) {
  return getDb().prepare(
    'SELECT type, value, first_seen, last_seen FROM name_history WHERE guild_id = ? AND user_id = ? ORDER BY first_seen ASC, last_seen ASC'
  ).all(guildId, userId);
}

function clearCache() { lastCache.clear(); }

module.exports = { getDb, recordName, recordMessage, getHistory, normalizeName, clearCache };
