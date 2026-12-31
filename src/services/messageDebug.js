// Debug pesan developer: menyimpan snapshot pesan dan editnya di memori,
// lalu mengirimkannya sebagai file JSON/TXT lewat `d dbgmsg dump`.
const util = require('node:util');
const storage = require('../utils/messageDebugStorage');

const records = new Map();
const recent = new Map();
// Pesan yang dilihat tapi tidak lolos filter — dipakai dashboard untuk
// menjelaskan kenapa hitungan tetap nol walau server ramai.
const filtered = new Map();

function snapshot(message) {
  if (!message) return null;
  try {
    if (typeof message.toJSON === 'function') return message.toJSON();
  } catch { /* fall through */ }
  return message.message || message;
}

function messageKey(guildId, messageId) {
  return `${guildId}:${messageId}`;
}

function bucket(guildId) {
  if (!records.has(guildId)) records.set(guildId, []);
  return records.get(guildId);
}

function matches(config, message) {
  if (!config.enabled) return false;
  const channelId = message?.channelId || message?.channel?.id;
  if (config.channels.length && !config.channels.includes(channelId)) return false;
  const authorId = message?.author?.id || message?.authorId;
  if (config.targets.length && !config.targets.includes(authorId)) return false;
  return true;
}

function add(guildId, event, message, previous = null) {
  const config = storage.getConfig(guildId);
  if (!matches(config, message)) {
    filtered.set(guildId, (filtered.get(guildId) || 0) + 1);
    return false;
  }
  const entry = {
    event,
    capturedAt: new Date().toISOString(),
    message: snapshot(message),
  };
  if (previous) entry.previous = snapshot(previous);
  const list = bucket(guildId);
  list.push(entry);
  if (list.length > config.limit) list.splice(0, list.length - config.limit);
  if (message?.id) recent.set(messageKey(guildId, message.id), entry);
  return true;
}

async function handleCreate(message) {
  if (!message?.guildId) return false;
  return add(message.guildId, 'create', message);
}

async function handleUpdate(oldMessage, newMessage) {
  if (!newMessage?.guildId) return false;
  let message = newMessage;
  if (message.partial && typeof message.fetch === 'function') {
    message = await message.fetch().catch(() => message);
  }
  const cached = message?.id ? recent.get(messageKey(message.guildId, message.id)) : null;
  return add(message.guildId, 'update', message, oldMessage || cached?.message || null);
}

async function handleDelete(message) {
  if (!message?.guildId) return false;
  const cached = message?.id ? recent.get(messageKey(message.guildId, message.id)) : null;
  const probe = message.author ? message : cached?.message;
  if (!probe) return false;
  return add(message.guildId, 'delete', probe);
}

function all(guildId) {
  return [...(records.get(guildId) || [])];
}

function clear(guildId) {
  records.delete(guildId);
  filtered.delete(guildId);
  for (const key of recent.keys()) {
    if (key.startsWith(guildId + ':')) recent.delete(key);
  }
}

// Ringkasan untuk dashboard: berapa pesan yang berhasil direkam, pecahan per
// event/channel, dan kapan rekaman terakhir masuk.
function stats(guildId) {
  const list = all(guildId);
  const byEvent = { create: 0, update: 0, delete: 0 };
  const byChannel = new Map();
  const unique = new Set();
  let lastCapturedAt = null;
  for (const entry of list) {
    byEvent[entry.event] = (byEvent[entry.event] || 0) + 1;
    const channelId = entry.message?.channelId || entry.message?.channel?.id || null;
    if (channelId) byChannel.set(channelId, (byChannel.get(channelId) || 0) + 1);
    if (entry.message?.id) unique.add(entry.message.id);
    if (entry.capturedAt && (!lastCapturedAt || entry.capturedAt > lastCapturedAt)) lastCapturedAt = entry.capturedAt;
  }
  const config = storage.getConfig(guildId);
  return {
    enabled: config.enabled,
    limit: config.limit,
    total: list.length,
    uniqueMessages: unique.size,
    byEvent,
    channels: [...byChannel.entries()]
      .map(([id, count]) => ({ id, count }))
      .sort((a, b) => b.count - a.count),
    lastCapturedAt,
    filteredOut: filtered.get(guildId) || 0,
    full: list.length >= config.limit,
  };
}

function dump(guildId, { format, limit } = {}) {
  const config = storage.getConfig(guildId);
  const outputFormat = storage.normalizeFormat(format) || config.format;
  const outputLimit = storage.normalizeLimit(limit) || config.limit;
  const rows = all(guildId)
    .slice(-outputLimit)
    .sort((a, b) => String(a.capturedAt || '').localeCompare(String(b.capturedAt || '')));
  let content;
  if (outputFormat === 'jsonfull') {
    // entries: kronologis (terlama -> terbaru). latestByMessage: state terakhir
    // per message id, supaya pesan lama yang di-update belakangan tidak
    // disalahartikan sebagai state terakhir.
    const latestByMessage = [...new Map(
      rows.filter(entry => entry.message?.id).map(entry => [String(entry.message.id), entry])
    ).values()];
    content = JSON.stringify({ entries: rows, latestByMessage }, null, 2);
  } else if (outputFormat === 'txt') {
    content = util.inspect(rows, { depth: null, colors: false, maxArrayLength: null, breakLength: 120 });
  } else {
    content = JSON.stringify(rows, null, 2);
  }
  const extension = outputFormat === 'txt' ? 'txt' : 'json';
  return {
    content,
    filename: `message-debug-${guildId}-${Date.now()}.${extension}`,
    contentType: outputFormat === 'txt' ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8',
    format: outputFormat,
    count: rows.length,
  };
}

module.exports = {
  handleCreate, handleUpdate, handleDelete, all, clear, dump, stats, snapshot, matches,
};
