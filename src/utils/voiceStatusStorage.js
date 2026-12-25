// Status channel voice yang "dikunci" per channel. Dipisah dari guild-settings
// karena kuncinya per channel, bukan per server.
const fs = require('node:fs');
const path = require('node:path');

const dir = path.resolve(process.cwd(), 'data');
const file = path.join(dir, 'voice-status-lock.json');

function readAll() {
  fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(file)) fs.writeFileSync(file, '{}\n');
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) || {};
  } catch {
    return {};
  }
}

function writeAll(data) {
  fs.mkdirSync(dir, { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n');
  fs.renameSync(tmp, file);
}

function getLock(guildId, channelId) {
  if (!guildId || !channelId) return null;
  const entry = readAll()[guildId]?.[channelId];
  if (!entry || typeof entry.text !== 'string') return null;
  return { ...entry, guildId, channelId };
}

function setLock(guildId, channelId, text) {
  const data = readAll();
  data[guildId] = data[guildId] || {};
  const entry = { text: String(text), updatedAt: Date.now() };
  data[guildId][channelId] = entry;
  writeAll(data);
  return { ...entry, guildId, channelId };
}

function removeLock(guildId, channelId) {
  const data = readAll();
  if (!data[guildId]?.[channelId]) return false;
  delete data[guildId][channelId];
  if (!Object.keys(data[guildId]).length) delete data[guildId];
  writeAll(data);
  return true;
}

function listLocks(guildId) {
  const channels = readAll()[guildId] || {};
  return Object.entries(channels).map(([channelId, entry]) => ({
    guildId, channelId, text: entry.text, updatedAt: entry.updatedAt,
  }));
}

function allLocks() {
  const data = readAll();
  return Object.entries(data).flatMap(([guildId, channels]) =>
    Object.entries(channels || {}).map(([channelId, entry]) => ({
      guildId, channelId, text: entry.text, updatedAt: entry.updatedAt,
    })));
}

module.exports = { getLock, setLock, removeLock, listLocks, allLocks };
