// Status runtime Dragneel untuk `/botinfo`.
//
// Semua angka diambil dari sumber murah: cache discord.js, `process.*`, sampler
// lag event loop, dan satu GET `/gateway` untuk latency REST. Tidak ada
// pengambilan member per server (mahal), dan database hanya diuji lewat
// agregat kecil supaya kegagalan koneksi tetap terdeteksi tanpa membebani.
const os = require('node:os');
const { performance } = require('node:perf_hooks');
const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags, Routes,
} = require('discord.js');
const pkg = require('../../package.json');
const { appEmoji } = require('./appEmoji');
const monitorStore = require('../utils/serverMonitoringStorage');
const serverMonitoring = require('./serverMonitoring');

const BUTTON_ID = 'botinfo:refresh';
const BUTTON_LABEL = 'Refresh Status';
const SAMPLE_MS = 250;
const REST_TIMEOUT_MS = 2500;
const REFRESH_COOLDOWN_MS = 3000;
const COOLDOWN_MAX_ENTRIES = 200;

// Urutan mengikuti enum `Status` discord.js: 0 = READY, 2 = RECONNECTING, dst.
const GATEWAY_STATUS = [
  'READY', 'CONNECTING', 'RECONNECTING', 'IDLE', 'NEARLY', 'DISCONNECTED',
  'WAITING_FOR_GUILDS', 'IDENTIFYING', 'RESUMING',
];

const COLORS = { healthy: 0x57F287, degraded: 0xFEE75C, disconnected: 0xED4245, unknown: 0x95A5A6 };
const STATUS_TEXT = {
  healthy: 'Healthy', degraded: 'Degraded', disconnected: 'Disconnected', unknown: 'Unknown',
};
const STATUS_ICON = {
  healthy: () => appEmoji.emoji('ui_ok', '🟢'),
  degraded: () => appEmoji.emoji('ui_warn', '🟡'),
  disconnected: () => appEmoji.emoji('ui_no', '🔴'),
  unknown: () => '⚪',
};
const LAG_LIMITS = { healthy: 20, degraded: 75 };

// State proses. Uptime sesi, jumlah reconnect, dan hitungan command hanya
// hidup di memori: semuanya kembali nol saat bot restart, sesuai definisi sesi.
const state = {
  client: null,
  sessionStartedAt: null,
  reconnects: 0,
  lastReconnectAt: null,
  lastDisconnectAt: null,
  lagTimer: null,
  lagSamples: [],
  eluBase: null,
  executed: 0,
  executedByCommand: new Map(),
  lastCommandAt: null,
  cooldowns: new Map(),
};

function attach(client) {
  state.client = client || null;
  state.sessionStartedAt = Date.now();
  startLagSampler();
  if (!client || typeof client.on !== 'function') return;
  client.on('shardDisconnect', () => { state.lastDisconnectAt = Date.now(); });
  client.on('shardReconnecting', () => {
    state.reconnects += 1;
    state.lastReconnectAt = Date.now();
  });
  client.on('shardResume', () => { state.lastReconnectAt = Date.now(); });
  client.on('shardError', () => { state.lastDisconnectAt = Date.now(); });
  // Sesi dihitung dari siap-terhubung, bukan dari proses start: restart bot
  // tanpa koneksi gateway berarti sesinya memang belum berjalan.
  client.once('ready', () => { state.sessionStartedAt = Date.now(); });
}

function recordCommand(name) {
  const key = String(name || '').slice(0, 32);
  if (!key) return;
  state.executed += 1;
  state.executedByCommand.set(key, (state.executedByCommand.get(key) || 0) + 1);
  state.lastCommandAt = Date.now();
}

function reset() {
  state.client = null;
  state.sessionStartedAt = null;
  state.reconnects = 0;
  state.lastReconnectAt = null;
  state.lastDisconnectAt = null;
  state.eluBase = null;
  state.executed = 0;
  state.executedByCommand.clear();
  state.lastCommandAt = null;
  state.cooldowns.clear();
  state.lagSamples = [];
  if (state.lagTimer) { clearInterval(state.lagTimer); state.lagTimer = null; }
}

// ---------- Format ----------

function formatDuration(ms) {
  if (ms == null || ms === '') return '—';
  const value = Number(ms);
  if (!Number.isFinite(value) || value < 0) return '—';
  const total = Math.floor(value / 1000);
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (days) return `${days}d ${hours}h ${minutes}m`;
  if (hours) return `${hours}h ${minutes}m ${seconds}s`;
  if (minutes) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

function formatBytes(bytes) {
  if (bytes == null || bytes === '') return '—';
  const value = Number(bytes);
  if (!Number.isFinite(value) || value < 0) return '—';
  const mb = value / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${mb.toFixed(1)} MB`;
}

function percentLabel(value, digits = 1) {
  if (value == null || value === '') return '—';
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  return `${n.toFixed(digits)}%`;
}

function msLabel(value) {
  if (value == null || value === '') return '—';
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  return n < 10 ? `${n.toFixed(1)} ms` : `${Math.round(n)} ms`;
}

// CPU dari selisih `process.cpuUsage()` (mikrodetik) dibagi waktu berjalan.
// 100% berarti satu core penuh; nilai > 100% wajar pada proses multi-core.
function cpuPercentFrom(usage, elapsedMicros) {
  const total = Number(usage?.user || 0) + Number(usage?.system || 0);
  const elapsed = Number(elapsedMicros);
  if (!Number.isFinite(total) || !Number.isFinite(elapsed) || elapsed <= 0) return null;
  return (total / elapsed) * 100;
}

function gatewayStatusLabel(status) {
  const index = Number(status);
  if (!Number.isInteger(index) || index < 0) return 'UNKNOWN';
  return GATEWAY_STATUS[index] || `STATUS_${index}`;
}

function presenceLabel(status) {
  return { online: 'Online', idle: 'Idle', dnd: 'DND', offline: 'Offline' }[String(status || '')] || 'Unknown';
}

// ---------- Pengukuran ----------

// Timer sengaja tidak di-unref: sampel CPU harus benar-benar menunggu
// interval, termasuk saat proses hanya menjalankan satu perintah ini.
function delay(ms) {
  return new Promise(resolve => { setTimeout(resolve, ms); });
}

async function sampleCpu(sampleMs = SAMPLE_MS) {
  const start = process.cpuUsage();
  const startedAt = performance.now();
  await delay(sampleMs);
  const elapsedMs = performance.now() - startedAt;
  return {
    percent: cpuPercentFrom(process.cpuUsage(start), elapsedMs * 1000),
    // Selisih timer ini dengan durasi yang diminta = lag event loop sesaat,
    // dipakai kalau sampler periodik belum punya sampel (mis. baru start).
    lagMs: Math.max(0, elapsedMs - sampleMs),
  };
}

async function measureRest(client, timeoutMs = REST_TIMEOUT_MS) {
  const rest = client?.rest;
  if (!rest || typeof rest.get !== 'function') return null;
  const startedAt = performance.now();
  let timer = null;
  try {
    await Promise.race([
      rest.get(Routes.gateway()),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), timeoutMs); }),
    ]);
    return performance.now() - startedAt;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// Database diuji lewat agregat kecil di tabel server monitoring: cukup untuk
// membuktikan koneksi hidup tanpa menyentuh tabel besar.
async function checkDatabase() {
  const startedAt = performance.now();
  try {
    const result = monitorStore.stats();
    if (!result || !Number.isFinite(Number(result.total))) throw new Error('query tidak mengembalikan hasil');
    return { status: 'healthy', latencyMs: performance.now() - startedAt, monitoredGuilds: Number(result.total) };
  } catch (error) {
    return { status: 'disconnected', latencyMs: null, error: String(error?.message || error) };
  }
}

function checkMonitoring() {
  try {
    if (!serverMonitoring.isEnabled()) return { status: 'unknown', detail: 'nonaktif' };
    const lastSync = Number(monitorStore.getState(serverMonitoring.SYNC_STATE_KEY)) || null;
    if (!lastSync) return { status: 'degraded', detail: 'belum sinkron' };
    return { status: 'healthy', detail: `sinkron ${formatDuration(Date.now() - lastSync)} lalu` };
  } catch {
    return { status: 'unknown', detail: 'tidak terbaca' };
  }
}

function gatewayHealth(client) {
  const label = gatewayStatusLabel(client?.ws?.status);
  if (!client || client?.ws?.status == null) return { status: 'unknown', detail: label };
  const status = Number(client.ws.status);
  if (status === 0) return { status: 'healthy', detail: label };
  // RECONNECTING (2) dan RESUMING (8) masih bisa pulih sendiri.
  if (status === 2 || status === 8 || status === 1 || status === 7) return { status: 'degraded', detail: label };
  return { status: 'disconnected', detail: label };
}

function eventLoopHealth(lagMeanMs, utilization) {
  if (!Number.isFinite(lagMeanMs)) return { status: 'unknown', detail: 'belum terukur' };
  const detail = `${msLabel(lagMeanMs)}${Number.isFinite(utilization) ? ` • ELU ${percentLabel(utilization * 100, 0)}` : ''}`;
  if (lagMeanMs > LAG_LIMITS.degraded) return { status: 'disconnected', detail };
  if (lagMeanMs > LAG_LIMITS.healthy) return { status: 'degraded', detail };
  return { status: 'healthy', detail };
}

// Event loop lag diukur dari selisih waktu timer yang seharusnya berbunyi
// dengan waktu aslinya. `monitorEventLoopDelay` bawaan Node mencatat durasi
// interval penuh (mean ~= resolution), sehingga tidak bisa dipakai apa adanya.
const LAG_INTERVAL_MS = 500;
const LAG_WINDOW = 60;

function pushLagSample(lagMs) {
  const value = Number(lagMs);
  if (!Number.isFinite(value) || value < 0) return;
  state.lagSamples.push(value);
  if (state.lagSamples.length > LAG_WINDOW) state.lagSamples.splice(0, state.lagSamples.length - LAG_WINDOW);
}

function startLagSampler(intervalMs = LAG_INTERVAL_MS) {
  if (state.lagTimer) return;
  let expected = performance.now() + intervalMs;
  state.lagTimer = setInterval(() => {
    const now = performance.now();
    pushLagSample(Math.max(0, now - expected));
    expected = now + intervalMs;
  }, intervalMs);
  state.lagTimer.unref?.();
}

function lagStats() {
  if (!state.lagSamples.length) return { mean: null, max: null };
  const mean = state.lagSamples.reduce((sum, value) => sum + value, 0) / state.lagSamples.length;
  return { mean, max: Math.max(...state.lagSamples) };
}

function sampleEventLoop() {
  const now = performance.eventLoopUtilization();
  const base = state.eluBase || now;
  const delta = performance.eventLoopUtilization(now, base);
  state.eluBase = now;
  const { mean, max } = lagStats();
  return {
    lagMean: mean,
    lagMax: max,
    utilization: Number.isFinite(delta?.utilization) ? delta.utilization : null,
  };
}

function registeredCommandCount() {
  // Di-require di dalam fungsi: `commands/registry` memuat modul command yang
  // salah satunya memuat service ini, jadi import di puncak file akan melingkar.
  try {
    const { commandCount } = require('../commands/registry');
    return typeof commandCount === 'function' ? commandCount() : null;
  } catch {
    return null;
  }
}

function shardInfo(client) {
  const ids = client?.shard?.ids;
  const shardId = Array.isArray(ids) && ids.length ? Number(ids[0]) : 0;
  const shardCount = Number(client?.shard?.count ?? client?.options?.shardCount ?? 1) || 1;
  return { shardId, shardCount };
}

// ---------- Kumpulan metrik ----------

function settle(run, fallback) {
  return Promise.resolve().then(run).catch(() => fallback);
}

async function collectMetrics({ client = state.client, sampleMs = SAMPLE_MS, deps = {} } = {}) {
  const sampleCpuFn = deps.sampleCpu || sampleCpu;
  const measureRestFn = deps.measureRest || measureRest;
  const checkDatabaseFn = deps.checkDatabase || checkDatabase;
  const nowFn = deps.now || Date.now;
  const memoryFn = deps.memoryUsage || (() => process.memoryUsage());

  startLagSampler();
  const memory = memoryFn();
  // Satu sumber yang gagal tidak boleh menjatuhkan seluruh laporan.
  const [cpuSample, restLatency, database] = await Promise.all([
    settle(() => sampleCpuFn(sampleMs), { percent: null, lagMs: null }),
    settle(() => measureRestFn(client), null),
    settle(() => checkDatabaseFn(), { status: 'disconnected', latencyMs: null }),
  ]);
  const loop = sampleEventLoop();
  // Sampel periodik lebih stabil; sampel CPU jadi cadangan saat bot baru hidup.
  if (loop.lagMean == null && Number.isFinite(cpuSample?.lagMs)) {
    loop.lagMean = cpuSample.lagMs;
    loop.lagMax = cpuSample.lagMs;
  }
  const cpuPercent = cpuSample?.percent;
  const { shardId, shardCount } = shardInfo(client);
  const sessionUptimeMs = client?.uptime != null
    ? Number(client.uptime)
    : (state.sessionStartedAt ? nowFn() - state.sessionStartedAt : null);

  return {
    collectedAt: nowFn(),
    bot: {
      username: client?.user?.username || 'Dragneel',
      id: client?.user?.id || null,
      avatarUrl: typeof client?.user?.displayAvatarURL === 'function'
        ? client.user.displayAvatarURL({ size: 128 })
        : null,
      createdAt: client?.user?.createdAt || null,
      status: presenceLabel(client?.user?.presence?.status || (client?.isReady?.() ? 'online' : 'offline')),
      version: pkg.version || null,
      sessionUptimeMs,
      processUptimeMs: process.uptime() * 1000,
    },
    connection: {
      wsPing: Number.isFinite(Number(client?.ws?.ping)) ? Number(client.ws.ping) : null,
      restLatencyMs: Number.isFinite(restLatency) ? restLatency : null,
      gateway: gatewayStatusLabel(client?.ws?.status),
      shardId,
      shardCount,
      reconnects: state.reconnects,
      lastReconnectAt: state.lastReconnectAt,
    },
    stats: {
      guilds: client?.guilds?.cache?.size ?? null,
      users: client?.guilds?.cache
        ? [...client.guilds.cache.values()].reduce((sum, guild) => sum + (Number(guild?.memberCount) || 0), 0)
        : null,
      cachedUsers: client?.users?.cache?.size ?? null,
      channels: client?.channels?.cache?.size ?? null,
      registeredCommands: registeredCommandCount(),
      executedCommands: state.executed,
      monitoredGuilds: Number.isFinite(Number(database?.monitoredGuilds)) ? Number(database.monitoredGuilds) : null,
    },
    system: {
      rss: memory?.rss ?? null,
      heapUsed: memory?.heapUsed ?? null,
      heapTotal: memory?.heapTotal ?? null,
      external: memory?.external ?? null,
      cpuPercent: Number.isFinite(cpuPercent) ? cpuPercent : null,
      cores: os.cpus().length,
      lagMeanMs: loop.lagMean,
      lagMaxMs: loop.lagMax,
      eventLoopUtilization: loop.utilization,
      node: process.version,
      discordjs: require('discord.js').version || null,
      platform: `${os.platform()} ${os.release()}`,
      pid: process.pid,
    },
    health: {
      gateway: gatewayHealth(client),
      database: {
        status: database.status,
        detail: database.status === 'healthy'
          ? msLabel(database.latencyMs)
          : 'query gagal',
        latencyMs: database.latencyMs ?? null,
      },
      eventLoop: eventLoopHealth(loop.lagMean, loop.utilization),
      monitoring: checkMonitoring(),
    },
  };
}

// ---------- Tampilan ----------

function overallStatus(health) {
  const values = Object.values(health || {}).map(entry => entry?.status);
  if (values.includes('disconnected')) return 'disconnected';
  if (values.includes('degraded')) return 'degraded';
  if (values.every(value => value === 'unknown')) return 'unknown';
  return 'healthy';
}

function healthLine(key, entry) {
  const status = entry?.status || 'unknown';
  const label = STATUS_TEXT[status] || 'Unknown';
  const detail = entry?.detail ? ` (${entry.detail})` : '';
  return `${STATUS_ICON[status]()} **${key}** — ${label}${detail}`;
}

function buildStatusEmbed(metrics) {
  const m = metrics;
  const color = COLORS[overallStatus(m.health)] || COLORS.unknown;
  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(appEmoji.label('ui_gear', 'DRAGNEEL • BOT STATUS', '⚙️'))
    .setFooter({ text: 'Dragneel • Bot Status' })
    .setTimestamp(new Date(m.collectedAt));
  if (m.bot.avatarUrl) embed.setThumbnail(m.bot.avatarUrl);

  const created = m.bot.createdAt ? `<t:${Math.floor(new Date(m.bot.createdAt).getTime() / 1000)}:D>` : '—';
  const sessionStart = Number.isFinite(m.bot.sessionUptimeMs)
    ? `<t:${Math.floor((m.collectedAt - m.bot.sessionUptimeMs) / 1000)}:t>`
    : '—';
  embed.addFields(
    {
      name: appEmoji.label('ui_user', 'Bot', '👤'),
      value: [
        `**${m.bot.username}**`,
        `ID \`${m.bot.id || '—'}\``,
        `Dibuat ${created}`,
        `Uptime sesi \`${formatDuration(m.bot.sessionUptimeMs)}\` (mulai ${sessionStart})`,
        `Uptime proses \`${formatDuration(m.bot.processUptimeMs)}\``,
        `Status \`${m.bot.status}\``,
        `Versi \`${m.bot.version || '—'}\``,
      ].join('\n'),
      inline: true,
    },
    {
      name: appEmoji.label('ui_chart', 'Koneksi', '📶'),
      value: [
        `WebSocket \`${msLabel(m.connection.wsPing)}\``,
        `REST API \`${msLabel(m.connection.restLatencyMs)}\``,
        `Gateway \`${m.connection.gateway}\``,
        `Shard \`${m.connection.shardId}/${m.connection.shardCount}\``,
        `Reconnect \`${m.connection.reconnects}\`${m.connection.lastReconnectAt ? ` (terakhir <t:${Math.floor(m.connection.lastReconnectAt / 1000)}:R>)` : ''}`,
      ].join('\n'),
      inline: true,
    },
    {
      name: appEmoji.label('ui_clipboard', 'Statistik', '📋'),
      value: [
        `Server \`${m.stats.guilds ?? '—'}\``,
        `Tercatat \`${m.stats.monitoredGuilds ?? '—'}\``,
        `User \`${m.stats.users ?? '—'}\``,
        `Cache user \`${m.stats.cachedUsers ?? '—'}\``,
        `Channel \`${m.stats.channels ?? '—'}\``,
        `Command \`${m.stats.registeredCommands ?? '—'}\``,
        `Dijalankan \`${m.stats.executedCommands}\``,
      ].join('\n'),
      inline: true,
    },
    {
      name: appEmoji.label('ui_calc', 'Sistem', '🧮'),
      value: [
        `RSS \`${formatBytes(m.system.rss)}\` • Heap \`${formatBytes(m.system.heapUsed)}/${formatBytes(m.system.heapTotal)}\` • External \`${formatBytes(m.system.external)}\``,
        `CPU \`${percentLabel(m.system.cpuPercent)}\` (${m.system.cores} core) • Lag \`${msLabel(m.system.lagMeanMs)}\` • ELU \`${percentLabel((m.system.eventLoopUtilization ?? NaN) * 100, 0)}\``,
        `Node \`${m.system.node}\` • discord.js \`${m.system.discordjs || '—'}\``,
        `${m.system.platform} • PID \`${m.system.pid}\``,
      ].join('\n'),
      inline: false,
    },
    {
      name: appEmoji.label('ui_ok', 'Kesehatan Layanan', '✅'),
      value: [
        healthLine('Gateway', m.health.gateway),
        healthLine('Database', m.health.database),
        healthLine('Event Loop', m.health.eventLoop),
        healthLine('Monitoring', m.health.monitoring),
      ].join('\n'),
      inline: false,
    },
  );
  return embed;
}

function buildRefreshRow() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(BUTTON_ID)
      .setLabel(BUTTON_LABEL)
      .setStyle(ButtonStyle.Secondary)
      .setEmoji(appEmoji.object('ui_refresh', '🔄')),
  );
}

// ---------- Tombol refresh ----------

function isButton(customId) {
  return customId === BUTTON_ID;
}

function pruneCooldowns(now) {
  if (state.cooldowns.size <= COOLDOWN_MAX_ENTRIES) return;
  for (const [userId, at] of state.cooldowns) {
    if (now - at > REFRESH_COOLDOWN_MS * 10) state.cooldowns.delete(userId);
  }
}

// Status ini tidak memuat data sensitif, jadi tombolnya boleh dipakai siapa pun
// yang melihat pesannya. Yang dibatasi hanya frekuensinya supaya satu orang
// tidak bisa memicu pengukuran CPU/REST terus-menerus.
async function handleButton(interaction, { client = state.client, sampleMs, deps } = {}) {
  const userId = interaction?.user?.id || 'unknown';
  const now = Date.now();
  const last = state.cooldowns.get(userId) || 0;
  if (now - last < REFRESH_COOLDOWN_MS) {
    await interaction.reply({
      content: `Tunggu ${Math.ceil((REFRESH_COOLDOWN_MS - (now - last)) / 1000)} detik sebelum refresh lagi.`,
      flags: MessageFlags.Ephemeral,
    }).catch(() => {});
    return;
  }
  state.cooldowns.set(userId, now);
  pruneCooldowns(now);

  try {
    // deferUpdate langsung dijawab agar klik tidak dianggap gagal saat sampel
    // CPU berjalan; pesan yang sama diedit, bukan pesan baru.
    await interaction.deferUpdate();
    const metrics = await collectMetrics({ client, sampleMs, deps });
    await interaction.editReply({ embeds: [buildStatusEmbed(metrics)], components: [buildRefreshRow()] });
  } catch (error) {
    console.error('[BotStatus] refresh:', error.message);
    const payload = { content: 'Gagal memperbarui status. Coba lagi sebentar lagi.', flags: MessageFlags.Ephemeral };
    if (interaction.deferred || interaction.replied) await interaction.followUp(payload).catch(() => {});
    else await interaction.reply(payload).catch(() => {});
  }
}

module.exports = {
  BUTTON_ID,
  BUTTON_LABEL,
  REFRESH_COOLDOWN_MS,
  COLORS,
  attach,
  reset,
  recordCommand,
  collectMetrics,
  buildStatusEmbed,
  buildRefreshRow,
  isButton,
  handleButton,
  // formatter & helper (dipakai tes)
  formatDuration,
  formatBytes,
  percentLabel,
  msLabel,
  cpuPercentFrom,
  gatewayStatusLabel,
  presenceLabel,
  eventLoopHealth,
  overallStatus,
  state,
};
