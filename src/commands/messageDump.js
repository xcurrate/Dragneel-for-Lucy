// Dump JSON satu pesan (semua tipe: content, embed, Components V2, attachment)
// untuk developer. Balas pesan, kirim link/ID, atau ambil pesan terbaru di channel.
const { AttachmentBuilder } = require('discord.js');

function reply(message, content, extra = {}) {
  return message.reply({ content, allowedMentions: { repliedUser: false, parse: [] }, ...extra });
}

function parseSource(args = []) {
  for (const arg of args) {
    const text = String(arg);
    if (/^\d{17,20}$/.test(text)) return { type: 'id', id: text };
    const link = text.match(/^<?https?:\/\/(?:www\.)?discord(?:app)?\.com\/channels\/(\d+)\/(\d+)\/(\d+)>?$/i);
    if (link) return { type: 'link', guildId: link[1], channelId: link[2], messageId: link[3] };
  }
  return null;
}

async function resolveMessage(message, source) {
  if (source?.type === 'link') {
    const channel = message.client?.channels?.cache?.get(source.channelId)
      || await message.client?.channels?.fetch?.(source.channelId).catch(() => null);
    return channel?.messages?.fetch?.(source.messageId).catch(() => null) || null;
  }
  if (source?.type === 'id') {
    return message.channel?.messages?.fetch?.(source.id).catch(() => null) || null;
  }
  if (message.reference?.messageId) {
    const found = await message.channel?.messages?.fetch?.(message.reference.messageId).catch(() => null);
    if (found) return found;
  }
  if (message.reference?.resolved) return message.reference.resolved;
  // Tanpa balasan/link: ambil pesan terbaru di channel (semua tipe).
  const collection = await message.channel?.messages?.fetch?.({ limit: 1 }).catch(() => null);
  if (!collection) return null;
  if (typeof collection.first === 'function') return collection.first() || null;
  return Object.values(collection)[0] || null;
}

function messageData(message) {
  let data = null;
  try {
    if (typeof message.toJSON === 'function') data = message.toJSON();
  } catch { /* fallback manual */ }
  if (!data || typeof data !== 'object') {
    const list = value => [...(value?.values?.() || [])];
    data = {
      id: message.id,
      channelId: message.channelId,
      guildId: message.guildId,
      createdTimestamp: message.createdTimestamp,
      type: message.type,
      system: message.system,
      content: message.content,
      authorId: message.author?.id,
      pinned: message.pinned,
      tts: message.tts,
      embeds: (message.embeds || []).map(embed => embed?.toJSON?.() || embed),
      components: (message.components || []).map(comp => comp?.toJSON?.() || comp),
      attachments: list(message.attachments).map(att => att?.toJSON?.() || att),
      stickers: list(message.stickers).map(sticker => sticker?.toJSON?.() || sticker),
      reference: message.reference || null,
      messageSnapshots: list(message.messageSnapshots).map(snap => snap?.toJSON?.() || snap),
      flags: message.flags?.bitfield ?? message.flags ?? null,
    };
  }
  // Pesan forward menyimpan isi asli di `messageSnapshots`; pastikan ikut.
  const snapshots = message.messageSnapshots?.values
    ? [...message.messageSnapshots.values()]
    : (message.messageSnapshots || []);
  if (snapshots.length && (!Array.isArray(data.messageSnapshots) || !data.messageSnapshots.length)) {
    data.messageSnapshots = snapshots.map(snap => snap?.toJSON?.() || snap);
  }
  return { capturedAt: new Date().toISOString(), ...data };
}


// --- Ekspor percakapan channel (rentang waktu WIB) ---------------------
const WIB_OFFSET = 7 * 60 * 60 * 1000;
const MAX_EXPORT_MESSAGES = 2000;
const DISCORD_EPOCH = 1420070400000n;

function pad2(n) { return String(n).padStart(2, '0'); }

function formatWib(ms) {
  const d = new Date(ms + WIB_OFFSET);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())} `
    + `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())} WIB`;
}

function wibNowParts(now = Date.now()) {
  const d = new Date(now + WIB_OFFSET);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() };
}

function wibDate(y, m, d, hh, mm) {
  return Date.UTC(y, m - 1, d, hh, mm, 0) - WIB_OFFSET;
}

function parseDateToken(token) {
  let match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(token);
  if (match) return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) };
  match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(token);
  if (match) return { y: Number(match[3]), m: Number(match[2]), d: Number(match[1]) };
  return null;
}

function parseTimeToken(token) {
  let match = /^(\d{1,2})[:.](\d{2})$/.exec(token);
  if (match) {
    const hh = Number(match[1]);
    const mm = Number(match[2]);
    return hh <= 23 && mm <= 59 ? { hh, mm } : null;
  }
  match = /^(\d{1,2})$/.exec(token);
  if (match) {
    const hh = Number(match[1]);
    return hh <= 23 ? { hh, mm: 0 } : null;
  }
  return null;
}

// Rentang waktu: [tanggal] jam [tanggal jam_akhir]. Tanpa tanggal = hari ini WIB.
function parseTimeRange(tokens = [], now = Date.now()) {
  const dates = [];
  const times = [];
  for (const raw of tokens) {
    const token = String(raw);
    const date = parseDateToken(token);
    if (date) { dates.push(date); continue; }
    const time = parseTimeToken(token);
    if (time) { times.push(time); continue; }
    return { error: 'Waktu tidak dikenal: ' + token + '. Contoh: 08:00 atau 2026-12-02 08:00.' };
  }
  if (!times.length) return { error: 'Sebutkan jam, mis. 08:00.' };
  const base = dates[0] || wibNowParts(now);
  const start = wibDate(base.y, base.m, base.d, times[0].hh, times[0].mm);
  let end;
  if (times[1]) {
    const endBase = dates[1] || base;
    end = wibDate(endBase.y, endBase.m, endBase.d, times[1].hh, times[1].mm);
  } else if (dates[1]) {
    end = wibDate(dates[1].y, dates[1].m, dates[1].d, 23, 59);
  } else {
    end = now;
  }
  if (start > end) [start, end] = [end, start];
  return { start, end };
}

async function resolveChannel(message, arg) {
  const text = String(arg || '').trim();
  const mention = /^<#(\d{17,20})>$/.exec(text);
  const id = mention ? mention[1] : (/^\d{17,20}$/.test(text) ? text : null);
  if (id) {
    return message.client?.channels?.cache?.get?.(id)
      || await message.client?.channels?.fetch?.(id).catch(() => null);
  }
  if (text.startsWith('#')) {
    const name = text.slice(1).toLowerCase();
    const direct = message.guild?.channels?.cache?.find?.(ch => ch.name?.toLowerCase() === name && ch.isTextBased?.());
    if (direct) return direct;
    // Thread aktif tidak selalu ada di cache channel; cari di active threads.
    try {
      const active = await message.guild?.channels?.fetchActiveThreads?.();
      const thread = active?.threads?.find?.(th => th.name?.toLowerCase() === name)
        || active?.threads?.cache?.find?.(th => th.name?.toLowerCase() === name);
      if (thread) return thread;
    } catch { /* ignore */ }
    return null;
  }
  return null;
}

function snowflakeFromMs(ms) {
  const value = (BigInt(Math.max(0, Math.floor(ms))) - DISCORD_EPOCH) << 22n;
  return value.toString();
}

async function fetchChannelMessages(channel, startMs, endMs, { max = MAX_EXPORT_MESSAGES } = {}) {
  const messages = [];
  let after = snowflakeFromMs(startMs);
  let truncated = false;
  while (messages.length < max) {
    const batch = await channel.messages.fetch({ limit: 100, after }).catch(() => null);
    if (!batch) break;
    const list = [...batch.values()].sort((a, b) => a.createdTimestamp - b.createdTimestamp);
    if (!list.length) break;
    for (const msg of list) {
      if (msg.createdTimestamp < startMs) continue;
      if (msg.createdTimestamp > endMs) return { messages, truncated };
      messages.push(msg);
      if (messages.length >= max) { truncated = true; break; }
    }
    after = list[list.length - 1].id;
    if (list.length < 100) break;
  }
  return { messages, truncated };
}

// Ambil pesan asli dari forward (`reference.type === 1`). `messageSnapshots`
// kadang hanya berisi ID, jadi isi aslinya harus di-fetch.
async function fetchForwardedMessage(message, target) {
  const ref = target?.reference;
  if (!ref || !ref.messageId) return null;
  if (Number(ref.type) !== 1 && ref.type !== 'FORWARD') return null;
  try {
    if (typeof target.fetchReference === 'function') {
      const fetched = await target.fetchReference();
      if (fetched) return fetched;
    }
  } catch { /* fallback */ }
  try {
    const channel = message.client?.channels?.cache?.get?.(ref.channelId)
      || await message.client?.channels?.fetch?.(ref.channelId).catch(() => null);
    return await channel?.messages?.fetch?.(ref.messageId).catch(() => null) || null;
  } catch { return null; }
}

async function attachForwardedMessages(client, messages) {
  for (const msg of messages || []) {
    if (Number(msg.reference?.type) !== 1 && msg.reference?.type !== 'FORWARD') continue;
    const original = await fetchForwardedMessage({ client }, msg);
    if (original) msg.forwardedMessage = messageData(original);
  }
}

function buildTranscript({ channel, start, end, messages, truncated }) {
  const lines = [
    `# Channel: #${channel.name} (${channel.id})`,
    `# Dari: ${formatWib(start)}`,
    `# Sampai: ${formatWib(end)}`,
    `# Jumlah: ${messages.length}${truncated ? ' (dipotong)' : ''}`,
    ''
  ];
  for (const msg of messages) {
    const author = msg.author
      ? `${msg.author.username}${msg.author.bot ? ' [bot]' : ''} (${msg.author.id})`
      : 'unknown';
    lines.push(`[${formatWib(msg.createdTimestamp)}] ${author}: ${msg.content || ''}`);
    const snapshots = msg.messageSnapshots?.values
      ? [...msg.messageSnapshots.values()]
      : (msg.messageSnapshots || []);
    for (const snap of snapshots) {
      if (typeof snap === 'string') continue;
      const snapAuthor = snap.author
        ? `${snap.author.username}${snap.author.bot ? ' [bot]' : ''} (${snap.author.id})`
        : 'unknown';
      lines.push(`    [forwarded] ${snapAuthor}: ${snap.content || ''}`);
      for (const embed of snap.embeds || []) {
        const title = embed.title || embed.author?.name || '';
        const desc = embed.description || '';
        lines.push(`    [forwarded embed] ${title}${desc ? ' — ' + String(desc).replace(/\n/g, ' ') : ''}`);
      }
      const snapAttachments = snap.attachments?.values ? [...snap.attachments.values()] : (snap.attachments || []);
      for (const att of snapAttachments) lines.push(`    [forwarded attachment] ${att.name || 'file'} ${att.url || ''}`);
    }
    if (msg.forwardedMessage) {
      const fwd = msg.forwardedMessage;
      const fwdAuthor = fwd.author
        ? `${fwd.author.username}${fwd.author.bot ? ' [bot]' : ''} (${fwd.author.id})`
        : (fwd.authorId || 'unknown');
      lines.push(`    [forwarded] ${fwdAuthor}: ${fwd.content || ''}`);
      for (const embed of fwd.embeds || []) {
        const title = embed.title || embed.author?.name || '';
        const desc = embed.description || '';
        lines.push(`    [forwarded embed] ${title}${desc ? ' — ' + String(desc).replace(/\n/g, ' ') : ''}`);
      }
      const fwdAttachments = fwd.attachments?.values ? [...fwd.attachments.values()] : (fwd.attachments || []);
      for (const att of fwdAttachments) lines.push(`    [forwarded attachment] ${att.name || 'file'} ${att.url || ''}`);
    }
    for (const embed of msg.embeds || []) {
      const title = embed.title || embed.author?.name || '';
      const desc = embed.description || '';
      lines.push(`    [embed] ${title}${desc ? ' — ' + String(desc).replace(/\n/g, ' ') : ''}`);
    }
    const attachments = msg.attachments?.values ? [...msg.attachments.values()] : (msg.attachments || []);
    for (const att of attachments) lines.push(`    [attachment] ${att.name || 'file'} ${att.url || ''}`);
    for (const comp of msg.components || []) lines.push(`    [components] type ${comp.type}`);
  }
  return lines.join('\n');
}

function transcriptJson({ channel, start, end, messages, truncated }) {
  return {
    channel: { id: channel.id, name: channel.name },
    start: new Date(start).toISOString(),
    end: new Date(end).toISOString(),
    count: messages.length,
    truncated,
    messages: messages.map(msg => ({ ...messageData(msg), forwardedMessage: msg.forwardedMessage || null })),
  };
}

async function exportChannelMessages(message, channel, start, end) {
  const { messages, truncated } = await fetchChannelMessages(channel, start, end);
  if (!messages.length) return reply(message, 'Tidak ada pesan pada rentang waktu itu.');
  await attachForwardedMessages(message.client, messages);
  const txt = buildTranscript({ channel, start, end, messages, truncated });
  const json = transcriptJson({ channel, start, end, messages, truncated });
  const jsonText = JSON.stringify(json, null, 2);
  const files = [new AttachmentBuilder(Buffer.from(txt, 'utf8'), { name: 'transcript.txt' })];
  if (Buffer.byteLength(jsonText, 'utf8') <= 7 * 1024 * 1024) {
    files.push(new AttachmentBuilder(Buffer.from(jsonText, 'utf8'), { name: 'transcript.json' }));
  }
  const content = `Transcript #${channel.name}: ${messages.length} pesan (${formatWib(start)} → ${formatWib(end)})${truncated ? ' • dipotong' : ''}.`;
  if (message.author?.send) {
    try {
      await message.author.send({ content, files, allowedMentions: { parse: [] } });
      return true;
    } catch { /* fallback ke channel */ }
  }
  await reply(message, content, { files });
  return true;
}

async function handleChannelExport(message, args, prefix, deps = {}) {
  const isDeveloper = deps.isDeveloper || (() => false);
  if (!isDeveloper(message)) return reply(message, 'Fitur debug pesan hanya untuk developer bot.');
  const channel = await resolveChannel(message, args[0]);
  if (!channel) return reply(message, 'Channel/thread tidak ditemukan. Pakai `#channel`/`#thread`, `<#ID>`, atau ID (dengan `dump channel`).');
  if (!channel.isTextBased?.()) return reply(message, 'Channel itu bukan channel teks.');
  const range = parseTimeRange(args.slice(1));
  if (range.error) {
    return reply(message, range.error + '\nFormat: `' + prefix + ' dump <#channel> <jam> [jam_akhir]` atau `' + prefix + ' dump <#channel> <tanggal> <jam>`.');
  }
  return exportChannelMessages(message, channel, range.start, range.end);
}

// Pesan sistem THREAD_CREATED (type 18) menyimpan ID thread di reference.channelId.
function threadIdFromCreatedMessage(target) {
  return Number(target?.type) === 18 && target?.reference?.channelId
    ? String(target.reference.channelId)
    : null;
}

async function handleDumpCommand(message, args, prefix, deps = {}) {
  const isDeveloper = deps.isDeveloper || (() => false);
  if (!isDeveloper(message)) return reply(message, 'Fitur debug pesan hanya untuk developer bot.');
  const first = String(args[0] || '').toLowerCase();
  if (['channel', 'ch', 'export', 'ekspor', 'transcript'].includes(first)) {
    return handleChannelExport(message, args.slice(1), prefix, deps);
  }
  if (/^<#\d{17,20}>$/.test(String(args[0] || '')) || String(args[0] || '').startsWith('#')) {
    return handleChannelExport(message, args, prefix, deps);
  }
  const source = parseSource(args);
  const target = await resolveMessage(message, source);
  if (!target) {
    return reply(message, 'Pesan tidak ditemukan. Balas pesan, kirim link/ID, atau jalankan di channel yang berisi pesan.');
  }
  // Link pesan THREAD_CREATED: dump seluruh isi thread, bukan pesan sistemnya.
  const threadId = threadIdFromCreatedMessage(target);
  if (threadId) {
    const thread = message.client?.channels?.cache?.get?.(threadId)
      || await message.client?.channels?.fetch?.(threadId).catch(() => null);
    if (thread?.isTextBased?.()) {
      const start = Math.max(1420070400000, Number(thread.createdTimestamp) || 0);
      return exportChannelMessages(message, thread, start, Date.now());
    }
  }
  // Pesan yang berada di dalam thread: dump seluruh thread.
  if (target.channel?.isThread?.()) {
    const start = Math.max(1420070400000, Number(target.channel.createdTimestamp) || 0);
    return exportChannelMessages(message, target.channel, start, Date.now());
  }
  const data = messageData(target);
  const forwarded = await fetchForwardedMessage(message, target);
  if (forwarded) data.forwardedMessage = messageData(forwarded);
  const file = new AttachmentBuilder(Buffer.from(JSON.stringify(data, null, 2), 'utf8'), { name: 'message-debug.json' });
  const content = `Debug pesan \`${target.id}\` (${target.author?.username || 'unknown'}${target.author?.bot ? ' • bot' : ''}).`;
  if (message.author?.send) {
    try {
      await message.author.send({ content, files: [file], allowedMentions: { parse: [] } });
      return true;
    } catch { /* fallback ke channel */ }
  }
  await reply(message, content, { files: [file] });
  return true;
}

module.exports = {
  handleDumpCommand, handleChannelExport, exportChannelMessages, threadIdFromCreatedMessage, parseSource, messageData, resolveMessage,
  parseTimeRange, parseDateToken, parseTimeToken, resolveChannel, fetchChannelMessages,
  buildTranscript, transcriptJson, formatWib, MAX_EXPORT_MESSAGES,
  fetchForwardedMessage, attachForwardedMessages,
};
