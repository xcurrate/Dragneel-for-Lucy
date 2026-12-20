// Pemantauan server: mencatat server yang mengundang Dragneel dan mengirim
// laporannya ke satu channel khusus.
//
// Alur:
//   startup  -> `start(client)` menjalankan sinkronisasi awal (server lama)
//   gabung   -> `handleGuildCreate` (NEW / REJOINED)
//   keluar   -> `handleGuildDelete` (SERVER LEFT, riwayat tetap disimpan)
//
// Semua laporan lewat satu antrean (`enqueue`) supaya tidak ada dua laporan
// yang dikirim bersamaan. Keputusan "perlu lapor atau tidak" dibaca dari SQLite,
// bukan dari memori, sehingga bot restart tidak mengirim ulang laporan lama dan
// event `guildCreate` yang datang saat sinkronisasi berjalan tetap hanya
// menghasilkan satu laporan.
const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const store = require('../utils/serverMonitoringStorage');
const monitorEmoji = require('./serverMonitorEmoji');

// Channel laporan bisa diganti lewat env tanpa menyentuh kode.
const DEFAULT_CHANNEL_ID = '1583823218123477114';
const CHANNEL_ENV = 'SERVER_MONITOR_CHANNEL_ID';
const FOOTER = 'Dragneel Server Monitoring System';

// Judul tanpa emoji unicode: ikonnya datang dari emoji aplikasi bot
// (`serverMonitorEmoji`), jadi tampilan tetap konsisten dengan identitas Dragneel.
const TITLES = {
  new: 'NEW SERVER',
  existing: 'EXISTING SERVER',
  rejoined: 'REJOINED SERVER',
  left: 'SERVER LEFT',
};
const COLORS = {
  new: 0x57f287,
  existing: 0x5865f2,
  rejoined: 0xfee75c,
  left: 0xed4245,
};

const settings = {
  batchSize: 5,
  batchDelayMs: 1200,
  sendGapMs: 350,
  retries: 3,
  retryBaseMs: 800,
  timeoutMs: 10000,
};
const OWNER_TIMEOUT_MS = 4000;
const WARNING_COOLDOWN_MS = 5 * 60 * 1000;
const SYNC_STATE_KEY = 'initial_sync_completed_at';

let client = null;
let queue = Promise.resolve();
let syncPromise = null;
let lastWarning = { at: 0, message: '' };

function channelId() {
  const value = (process.env[CHANNEL_ENV] || DEFAULT_CHANNEL_ID || '').trim();
  return value || null;
}

// `SERVER_MONITOR_ENABLED=0` mematikan fitur tanpa menghapus channel ID.
function isEnabled() {
  const flag = String(process.env.SERVER_MONITOR_ENABLED ?? '').trim().toLowerCase();
  if (flag === '0' || flag === 'false' || flag === 'off') return false;
  return Boolean(channelId());
}

function configure(overrides = {}) {
  for (const [key, value] of Object.entries(overrides)) {
    if (key in settings && Number.isFinite(Number(value))) settings[key] = Number(value);
  }
  return { ...settings };
}

// Tes memakai `reset()` supaya state modul (client, antrean) tidak bocor antar kasus.
function reset() {
  client = null;
  queue = Promise.resolve();
  syncPromise = null;
  lastWarning = { at: 0, message: '' };
}

function attachClient(value) {
  if (value) client = value;
  return client;
}

function warn(message) {
  const now = Date.now();
  if (lastWarning.message === message && now - lastWarning.at < WARNING_COOLDOWN_MS) return;
  lastWarning = { at: now, message };
  console.warn('[ServerMonitor] ' + message);
}

function sleep(ms) {
  if (!(ms > 0)) return Promise.resolve();
  return new Promise(resolve => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });
}

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('timeout')), ms);
    timer.unref?.();
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// Antrean tunggal: laporan berikutnya baru mulai setelah laporan sebelumnya
// selesai, sehingga jeda antar-pesan konsisten dan tidak menabrak rate limit.
function enqueue(task) {
  const next = queue.then(() => task());
  queue = next.then(() => {}, () => {});
  return next;
}

function timestamp(value, style = 'F') {
  const ms = Number(value);
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  return `<t:${Math.floor(ms / 1000)}:${style}>`;
}

function text(value, fallback = '—') {
  const raw = String(value ?? '').trim();
  return raw ? raw.slice(0, 100) : fallback;
}

function code(value) {
  return value ? `\`${String(value).slice(0, 32)}\`` : '—';
}

function number(value) {
  return Number.isFinite(Number(value)) ? `\`${Number(value)}\`` : '—';
}

function ownerLine(record) {
  const id = record.ownerId ? `<@${record.ownerId}>` : null;
  const tag = record.ownerTag ? ` (${text(record.ownerTag, '')})` : '';
  return id ? id + tag : '—';
}

function statsLine(stats = {}) {
  return [
    monitorEmoji.label('existing', `Aktif: **${Number(stats.active) || 0}**`),
    monitorEmoji.label('total', `Pernah bergabung: **${Number(stats.total) || 0}**`),
    monitorEmoji.label('left', `Keluar: **${Number(stats.left) || 0}**`),
    monitorEmoji.label('new', `Baru: **${Number(stats.new) || 0}**`),
  ].join('\n');
}

function buildEmbed(kind, record, stats) {
  const embed = new EmbedBuilder()
    .setColor(COLORS[kind] ?? COLORS.existing)
    .setTitle(monitorEmoji.label(kind, TITLES[kind] ?? TITLES.existing))
    .setFooter({ text: FOOTER })
    .setTimestamp(new Date());

  if (kind === 'left') {
    embed.addFields(
      { name: 'Server Name', value: text(record.guildName), inline: true },
      { name: 'Server ID', value: code(record.guildId), inline: true },
      { name: 'Last Known Members', value: number(record.memberCount), inline: true },
      { name: 'Owner', value: ownerLine(record), inline: true },
      { name: 'Left Date', value: timestamp(record.leftAt), inline: true },
    );
  } else {
    const fields = [
      { name: 'Server Name', value: text(record.guildName), inline: true },
      { name: 'Server ID', value: code(record.guildId), inline: true },
      { name: 'Members', value: number(record.memberCount), inline: true },
      { name: 'Owner', value: ownerLine(record), inline: true },
      { name: 'Owner ID', value: code(record.ownerId), inline: true },
      { name: 'Server Created', value: timestamp(record.guildCreatedAt), inline: true },
      { name: 'Dragneel Joined', value: timestamp(record.joinedAt), inline: true },
    ];
    if (kind === 'rejoined') {
      fields.push({ name: 'Rejoined At', value: timestamp(record.joinedAt), inline: true });
    }
    embed.addFields(fields);
  }

  embed.addFields({
    name: monitorEmoji.label('stats', 'Statistik Server'),
    value: statsLine(stats),
    inline: false,
  });
  return embed;
}

async function resolveChannel() {
  const id = channelId();
  if (!id) return null;
  if (!client?.channels) {
    warn('client belum siap, laporan ditunda.');
    return null;
  }
  let channel = client.channels.cache?.get?.(id) ?? null;
  if (!channel) {
    try {
      channel = await withTimeout(client.channels.fetch(id), settings.timeoutMs);
    } catch (error) {
      warn(`channel ${id} tidak bisa diambil: ${error.message}`);
      return null;
    }
  }
  if (!channel) {
    warn(`channel ${id} tidak ditemukan.`);
    return null;
  }
  if (typeof channel.isTextBased === 'function' && !channel.isTextBased()) {
    warn(`channel ${id} bukan channel teks.`);
    return null;
  }
  try {
    const permissions = channel.permissionsFor?.(client.user);
    if (permissions && typeof permissions.has === 'function') {
      const needed = [PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks];
      if (!permissions.has(needed)) {
        warn(`tidak punya izin Send Messages/Embed Links di channel ${id}.`);
        return null;
      }
    }
  } catch (error) {
    warn(`gagal memeriksa izin channel ${id}: ${error.message}`);
  }
  return channel;
}

function retryDelay(error, attempt) {
  const ms = Number(error?.retryAfter);
  if (Number.isFinite(ms) && ms > 0) return ms + 250;
  const seconds = Number(error?.rawError?.retry_after);
  if (Number.isFinite(seconds) && seconds > 0) return seconds * 1000 + 250;
  return settings.retryBaseMs * (attempt + 1);
}

async function sendEmbed(embed) {
  const channel = await resolveChannel();
  if (!channel) return { sent: false, reason: 'channel' };
  for (let attempt = 0; attempt <= settings.retries; attempt++) {
    try {
      await withTimeout(
        channel.send({ embeds: [embed], allowedMentions: { parse: [] } }),
        settings.timeoutMs,
      );
      await sleep(settings.sendGapMs);
      return { sent: true };
    } catch (error) {
      // Timeout tidak diulang: pesan bisa saja sudah terkirim, dan Discord tidak
      // punya idempotency key, jadi percobaan kedua berisiko laporan ganda.
      if (error?.message === 'timeout') {
        warn('pengiriman laporan timeout, tidak diulang untuk menghindari laporan ganda.');
        return { sent: false, reason: 'timeout' };
      }
      if (attempt === settings.retries) {
        warn(`gagal mengirim laporan setelah ${settings.retries + 1} percobaan: ${error.message}`);
        return { sent: false, reason: 'send' };
      }
      await sleep(retryDelay(error, attempt));
    }
  }
  return { sent: false, reason: 'send' };
}

// Ringkasan satu server. `fetchOwner` hanya dipakai untuk event tunggal supaya
// sinkronisasi 100 server tidak memicu 100 panggilan REST (rawan rate limit).
async function guildSnapshot(guild, { fetchOwner = false } = {}) {
  const now = Date.now();
  const ownerId = guild?.ownerId || null;
  let ownerTag = null;
  const cached = ownerId ? guild?.members?.cache?.get?.(ownerId) : null;
  if (cached?.user) ownerTag = cached.user.tag || cached.user.username || null;
  if (!ownerTag && fetchOwner && typeof guild?.fetchOwner === 'function') {
    try {
      const member = await withTimeout(guild.fetchOwner(), OWNER_TIMEOUT_MS);
      ownerTag = member?.user?.tag || member?.user?.username || null;
    } catch {
      ownerTag = null;
    }
  }
  return {
    guildId: String(guild.id),
    guildName: guild.name || '(tanpa nama)',
    ownerId,
    ownerTag,
    memberCount: Number.isFinite(Number(guild.memberCount)) ? Number(guild.memberCount) : null,
    guildCreatedAt: guild.createdAt instanceof Date ? guild.createdAt.getTime() : null,
    joinedAt: guild.joinedAt instanceof Date ? guild.joinedAt.getTime() : now,
    leftAt: null,
    status: 'active',
  };
}

// Menentukan laporan yang masih perlu dikirim untuk satu server.
function decideEvent(mode, existing) {
  if (existing?.pendingEvent) return existing.pendingEvent;
  if (!existing) return mode === 'create' ? 'new' : 'existing';
  // Server yang dulu keluar lalu muncul lagi (event maupun saat sinkronisasi
  // setelah bot sempat offline) dilaporkan sebagai rejoin, bukan server baru.
  if (existing.status === 'left') return 'rejoined';
  if (!existing.lastReportedAt) return 'existing';
  return null;
}

async function processGuild(guild, mode) {
  await monitorEmoji.sync(client).catch(() => {});
  const snapshot = await guildSnapshot(guild, { fetchOwner: mode === 'create' });
  const existing = store.getGuild(snapshot.guildId);
  const event = decideEvent(mode, existing);
  if (!event) return { skipped: true, reason: 'sudah dilaporkan' };

  store.beginReport(snapshot.guildId, event, snapshot);
  const result = await sendEmbed(buildEmbed(event, snapshot, store.stats()));
  if (result.sent) store.finishReport(snapshot.guildId, event);
  return { event, sent: result.sent };
}

function handleGuildCreate(guild) {
  if (!guild?.id) return Promise.resolve({ skipped: true, reason: 'guild kosong' });
  return enqueue(async () => {
    try {
      return await processGuild(guild, 'create');
    } catch (error) {
      warn(`guildCreate ${guild.id} gagal: ${error.message}`);
      return { skipped: true, reason: 'error' };
    }
  }).catch(error => {
    warn(`guildCreate ${guild.id} gagal: ${error.message}`);
    return { skipped: true, reason: 'error' };
  });
}

function handleGuildDelete(guild) {
  if (!guild?.id) return Promise.resolve({ skipped: true, reason: 'guild kosong' });
  // `available === false` berarti Discord sedang gangguan, bukan Dragneel keluar.
  if (guild.available === false) return Promise.resolve({ skipped: true, reason: 'guild tidak tersedia' });
  return enqueue(async () => {
    try {
      await monitorEmoji.sync(client).catch(() => {});
      const stored = store.getGuild(guild.id);
      const leftAt = Date.now();
      const snapshot = {
        guildId: String(guild.id),
        guildName: stored?.guildName || guild.name || '(tidak diketahui)',
        ownerId: stored?.ownerId || guild.ownerId || null,
        ownerTag: stored?.ownerTag || null,
        memberCount: stored?.memberCount ?? (Number.isFinite(Number(guild.memberCount)) ? Number(guild.memberCount) : null),
        guildCreatedAt: stored?.guildCreatedAt
          ?? (guild.createdAt instanceof Date ? guild.createdAt.getTime() : null),
        joinedAt: stored?.joinedAt
          ?? (guild.joinedAt instanceof Date ? guild.joinedAt.getTime() : null),
        leftAt,
        status: 'left',
      };
      store.saveGuild({ ...snapshot, leftAt, status: 'left' });
      store.markLeft(snapshot.guildId, leftAt);
      const result = await sendEmbed(buildEmbed('left', snapshot, store.stats()));
      return { event: 'left', sent: result.sent };
    } catch (error) {
      warn(`guildDelete ${guild.id} gagal: ${error.message}`);
      return { skipped: true, reason: 'error' };
    }
  }).catch(error => {
    warn(`guildDelete ${guild.id} gagal: ${error.message}`);
    return { skipped: true, reason: 'error' };
  });
}

// Sinkronisasi awal: laporan yang tertunda dari run sebelumnya lebih dulu,
// lalu server di cache yang belum pernah dilaporkan. Dikirim per batch dengan
// jeda supaya tidak menabrak rate limit Discord.
async function runSync() {
  const startedAt = Date.now();
  const summary = { reported: 0, skipped: 0, failed: 0, pending: 0 };
  const pendingRows = store.listGuilds().filter(row => row.pendingEvent);
  summary.pending = pendingRows.length;

  for (const row of pendingRows) {
    const record = {
      guildId: row.guildId,
      guildName: row.guildName,
      ownerId: row.ownerId,
      ownerTag: row.ownerTag,
      memberCount: row.memberCount,
      guildCreatedAt: row.guildCreatedAt,
      joinedAt: row.joinedAt,
      leftAt: row.leftAt,
      status: row.status,
    };
    const result = await sendEmbed(buildEmbed(row.pendingEvent, record, store.stats()));
    if (result.sent) {
      store.finishReport(row.guildId, row.pendingEvent);
      summary.reported += 1;
    } else {
      summary.failed += 1;
    }
  }

  const cached = client?.guilds?.cache;
  const guilds = cached ? [...cached.values()] : [];
  for (let index = 0; index < guilds.length; index += settings.batchSize) {
    const batch = guilds.slice(index, index + settings.batchSize);
    for (const guild of batch) {
      try {
        const result = await processGuild(guild, 'sync');
        if (result.event) summary.reported += result.sent ? 1 : 0;
        else summary.skipped += 1;
        if (result.event && !result.sent) summary.failed += 1;
      } catch (error) {
        summary.failed += 1;
        warn(`sinkronisasi ${guild?.id} gagal: ${error.message}`);
      }
    }
    if (index + settings.batchSize < guilds.length) await sleep(settings.batchDelayMs);
  }

  store.setState(SYNC_STATE_KEY, String(Date.now()));
  console.log(
    `[ServerMonitor] sinkronisasi selesai dalam ${Date.now() - startedAt} ms: `
    + `${summary.reported} dilaporkan, ${summary.skipped} dilewati, ${summary.failed} gagal.`,
  );
  return summary;
}

function initialSync(value) {
  if (value) attachClient(value);
  if (!isEnabled()) return Promise.resolve({ disabled: true });
  if (syncPromise) return syncPromise;
  syncPromise = enqueue(runSync)
    .catch(error => {
      warn(`sinkronisasi awal gagal: ${error.message}`);
      return { error: error.message };
    })
    .finally(() => { syncPromise = null; });
  return syncPromise;
}

async function start(value) {
  if (value) attachClient(value);
  if (!isEnabled()) {
    console.warn('[ServerMonitor] SERVER_MONITOR_CHANNEL_ID kosong, fitur monitoring dimatikan.');
    return { disabled: true };
  }
  // Emoji diunggah lebih dulu supaya laporan pertama sudah memakai ikon kustom.
  await monitorEmoji.sync(client).catch(() => {});
  return initialSync();
}

module.exports = {
  DEFAULT_CHANNEL_ID,
  CHANNEL_ENV,
  FOOTER,
  TITLES,
  COLORS,
  SYNC_STATE_KEY,
  channelId,
  isEnabled,
  configure,
  reset,
  attachClient,
  start,
  initialSync,
  handleGuildCreate,
  handleGuildDelete,
  guildSnapshot,
  buildEmbed,
  statsLine,
  syncEmojis: () => monitorEmoji.sync(client),
};
