// Penyimpanan data server monitoring di SQLite `data/server-monitoring.db`.
//
// Satu baris per server, tidak pernah dihapus: server yang sudah keluar tetap
// tersimpan dengan `status = 'left'` supaya bisa dibedakan dari server baru saat
// Dragneel diundang kembali. `pending_event` menandai laporan yang belum
// terkirim (mis. channel sedang tidak bisa diakses) agar bisa dicoba lagi pada
// sinkronisasi berikutnya tanpa mengubah status laporannya.
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

let db = null;
let dbPath = null;

function paths() {
  const dir = path.resolve(process.cwd(), 'data');
  return { dir, dbFile: path.join(dir, 'server-monitoring.db') };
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
    CREATE TABLE IF NOT EXISTS monitored_guilds (
      guild_id TEXT PRIMARY KEY,
      guild_name TEXT,
      owner_id TEXT,
      owner_tag TEXT,
      member_count INTEGER,
      guild_created_at INTEGER,
      joined_at INTEGER,
      left_at INTEGER,
      status TEXT NOT NULL DEFAULT 'active',
      first_event TEXT,
      pending_event TEXT,
      first_reported_at INTEGER,
      last_reported_at INTEGER,
      report_count INTEGER NOT NULL DEFAULT 0,
      last_event TEXT,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_monitored_guilds_status ON monitored_guilds (status);
    CREATE TABLE IF NOT EXISTS monitor_state (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `);
  return db;
}

function toGuild(row) {
  if (!row) return null;
  return {
    guildId: row.guild_id,
    guildName: row.guild_name,
    ownerId: row.owner_id,
    ownerTag: row.owner_tag,
    memberCount: row.member_count,
    guildCreatedAt: row.guild_created_at,
    joinedAt: row.joined_at,
    leftAt: row.left_at,
    status: row.status,
    firstEvent: row.first_event,
    pendingEvent: row.pending_event,
    firstReportedAt: row.first_reported_at,
    lastReportedAt: row.last_reported_at,
    reportCount: row.report_count,
    lastEvent: row.last_event,
    updatedAt: row.updated_at,
  };
}

function getGuild(guildId) {
  if (!guildId) return null;
  return toGuild(getDb().prepare('SELECT * FROM monitored_guilds WHERE guild_id = ?').get(String(guildId)));
}

function listGuilds() {
  return getDb().prepare('SELECT * FROM monitored_guilds ORDER BY joined_at DESC').all().map(toGuild);
}

// Menyimpan data server yang sedang dipantau. `first_event` hanya diisi sekali
// agar statistik "server baru" tidak ikut menghitung rejoin.
function saveGuild(record) {
  const now = Date.now();
  getDb().prepare(`
    INSERT INTO monitored_guilds (
      guild_id, guild_name, owner_id, owner_tag, member_count, guild_created_at,
      joined_at, left_at, status, first_event, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(guild_id) DO UPDATE SET
      guild_name = excluded.guild_name,
      owner_id = excluded.owner_id,
      owner_tag = COALESCE(excluded.owner_tag, monitored_guilds.owner_tag),
      member_count = excluded.member_count,
      guild_created_at = COALESCE(excluded.guild_created_at, monitored_guilds.guild_created_at),
      joined_at = excluded.joined_at,
      left_at = excluded.left_at,
      status = excluded.status,
      first_event = COALESCE(monitored_guilds.first_event, excluded.first_event),
      updated_at = excluded.updated_at
  `).run(
    String(record.guildId),
    record.guildName || null,
    record.ownerId || null,
    record.ownerTag || null,
    Number.isFinite(record.memberCount) ? record.memberCount : null,
    Number.isFinite(record.guildCreatedAt) ? record.guildCreatedAt : null,
    Number.isFinite(record.joinedAt) ? record.joinedAt : now,
    Number.isFinite(record.leftAt) ? record.leftAt : null,
    record.status || 'active',
    record.firstEvent || null,
    now,
  );
  return getGuild(record.guildId);
}

// Menandai laporan yang akan dikirim. Bila pengiriman gagal, penanda ini tetap
// ada sehingga sinkronisasi berikutnya mencoba lagi dengan status yang sama.
function beginReport(guildId, event, record) {
  const database = getDb();
  saveGuild({ ...record, guildId });
  database.prepare('UPDATE monitored_guilds SET pending_event = ?, updated_at = ? WHERE guild_id = ?')
    .run(event, Date.now(), String(guildId));
  return getGuild(guildId);
}

function finishReport(guildId, event, now = Date.now()) {
  const database = getDb();
  database.prepare(`
    UPDATE monitored_guilds
       SET pending_event = NULL,
           last_event = ?,
           last_reported_at = ?,
           first_reported_at = COALESCE(first_reported_at, ?),
           first_event = COALESCE(first_event, ?),
           report_count = report_count + 1,
           updated_at = ?
     WHERE guild_id = ?
  `).run(event, now, now, event, now, String(guildId));
  return getGuild(guildId);
}

function markLeft(guildId, leftAt = Date.now()) {
  getDb().prepare(`
    UPDATE monitored_guilds
       SET status = 'left', left_at = ?, pending_event = NULL, updated_at = ?
     WHERE guild_id = ?
  `).run(leftAt, Date.now(), String(guildId));
  return getGuild(guildId);
}

// Statistik dihitung dari database, bukan dari cache Discord: server yang sudah
// keluar tetap dihitung di "pernah bergabung".
function stats() {
  const row = getDb().prepare(`
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active,
      SUM(CASE WHEN status = 'left' THEN 1 ELSE 0 END) AS left_count,
      SUM(CASE WHEN first_event = 'new' THEN 1 ELSE 0 END) AS new_count
    FROM monitored_guilds
  `).get();
  return {
    total: Number(row?.total) || 0,
    active: Number(row?.active) || 0,
    left: Number(row?.left_count) || 0,
    new: Number(row?.new_count) || 0,
  };
}

function getState(key) {
  if (!key) return null;
  const row = getDb().prepare('SELECT value FROM monitor_state WHERE key = ?').get(String(key));
  return row ? row.value : null;
}

function setState(key, value) {
  getDb().prepare(`
    INSERT INTO monitor_state (key, value, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(String(key), String(value), Date.now());
}

// Dipakai tes: tutup koneksi supaya direktori sementara bisa dihapus.
function close() {
  if (db) { try { db.close(); } catch { /* ignore */ } }
  db = null;
  dbPath = null;
}

module.exports = {
  getGuild,
  listGuilds,
  saveGuild,
  beginReport,
  finishReport,
  markLeft,
  stats,
  getState,
  setState,
  close,
};
