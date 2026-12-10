const fs = require('node:fs');
const path = require('node:path');
const file = path.resolve(process.cwd(), 'data', 'boss-damage.json');

function readAll() {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (error) {
    if (error.code !== 'ENOENT') console.error('[BossDamage] Read failed:', error.message);
    return { bosses: {} };
  }
}

function writeAll(data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, file);
}

// Kunci boss yang sama: satu event boss punya endedAt sama walau kartunya
// diposting/diedit jadi beberapa pesan. Tanpa ini damage bisa terhitung 2x.
function bossKey(boss) {
  return `${boss.kind}:${boss.endedAt || boss.id}`;
}

function saveBoss(boss) {
  if (!boss?.id) return null;
  const data = readAll();
  data.bosses ||= {};
  data.bosses[bossKey(boss)] = boss;
  writeAll(data);
  return boss;
}

function listBosses(guildId, { kind = null } = {}) {
  return Object.values(readAll().bosses || {})
    .filter(b => (!guildId || b.guildId === guildId) && (!kind || b.kind === kind))
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

function leaderboard(guildId, { kind = null, page = 1, pageSize = 10 } = {}) {
  const rows = new Map();
  for (const boss of listBosses(guildId, { kind })) {
    for (const entry of boss.entries || []) {
      const key = entry.userId || entry.username;
      const row = rows.get(key) || { userId: entry.userId, username: entry.username, damage: 0, bosses: 0, best: 0 };
      row.damage += entry.damage;
      row.bosses += 1;
      row.best = Math.max(row.best, entry.damage);
      if (entry.username) row.username = entry.username;
      rows.set(key, row);
    }
  }
  const sorted = [...rows.values()].sort((a, b) => b.damage - a.damage);
  const total = sorted.length;
  const size = Math.max(1, Number(pageSize) || 10);
  const pages = Math.max(1, Math.ceil(total / size));
  const current = Math.min(Math.max(1, Number(page) || 1), pages);
  return { rows: sorted.slice((current - 1) * size, current * size), total, page: current, pages };
}

module.exports = { saveBoss, listBosses, leaderboard, readAll };
