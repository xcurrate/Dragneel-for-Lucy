// Tes `/botinfo`: formatter, pengumpulan metrik, embed, dan tombol refresh.
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const botStatus = require('../src/services/botStatus');
const botinfo = require('../src/commands/botinfo');
const registry = require('../src/commands/registry');

const MB = 1024 * 1024;

function fakeClient(overrides = {}) {
  return {
    user: {
      id: '123456789012345678',
      username: 'Dragneel',
      displayAvatarURL: () => 'https://cdn.discordapp.com/avatars/1/a.png',
      createdAt: new Date('2026-01-05T10:00:00Z'),
      presence: { status: 'online' },
    },
    ws: { ping: 42, status: 0 },
    uptime: 3725000,
    readyAt: new Date(),
    isReady: () => true,
    guilds: { cache: new Map([['g1', { memberCount: 120 }], ['g2', { memberCount: 45 }]]) },
    users: { cache: new Map([['u1', {}], ['u2', {}]]) },
    channels: { cache: new Map([['c1', {}], ['c2', {}], ['c3', {}]]) },
    options: { shardCount: 1 },
    ...overrides,
  };
}

function stubDeps(overrides = {}) {
  return {
    sampleCpu: async () => ({ percent: 12.5, lagMs: 1.5 }),
    measureRest: async () => 118.4,
    checkDatabase: async () => ({ status: 'healthy', latencyMs: 1.2 }),
    memoryUsage: () => ({ rss: 128 * MB, heapUsed: 40 * MB, heapTotal: 64 * MB, external: 8 * MB }),
    ...overrides,
  };
}

function fakeInteraction(userId = 'user-1') {
  const calls = [];
  const interaction = {
    user: { id: userId },
    deferred: false,
    replied: false,
    calls,
    async deferUpdate() { interaction.deferred = true; calls.push('deferUpdate'); },
    async editReply(payload) { calls.push({ type: 'editReply', payload }); },
    async reply(payload) { interaction.replied = true; calls.push({ type: 'reply', payload }); },
    async followUp(payload) { calls.push({ type: 'followUp', payload }); },
  };
  return interaction;
}

function fieldValue(embed, namePart) {
  const field = embed.data.fields.find(f => f.name.includes(namePart));
  return field ? field.value : null;
}

test.beforeEach(() => {
  botStatus.reset();
  delete process.env.DISCORD_TOKEN;
});

test('formatDuration memakai satuan terbesar yang masuk akal', () => {
  assert.strictEqual(botStatus.formatDuration(0), '0s');
  assert.strictEqual(botStatus.formatDuration(65000), '1m 5s');
  assert.strictEqual(botStatus.formatDuration(3725000), '1h 2m 5s');
  assert.strictEqual(botStatus.formatDuration(90061000), '1d 1h 1m');
  assert.strictEqual(botStatus.formatDuration(null), '—');
  assert.strictEqual(botStatus.formatDuration(-5), '—');
});

test('formatBytes memakai MB lalu GB', () => {
  assert.strictEqual(botStatus.formatBytes(0), '0.0 MB');
  assert.strictEqual(botStatus.formatBytes(1.5 * MB), '1.5 MB');
  assert.strictEqual(botStatus.formatBytes(2048 * MB), '2.00 GB');
  assert.strictEqual(botStatus.formatBytes(undefined), '—');
});

test('cpuPercentFrom memakai selisih CPU time, bukan angka kumulatif', () => {
  // 0,5 detik CPU dalam 1 detik dinding = 50%.
  assert.strictEqual(botStatus.cpuPercentFrom({ user: 250000, system: 250000 }, 1_000_000), 50);
  // Proses yang memakai dua core bisa melewati 100%.
  assert.strictEqual(botStatus.cpuPercentFrom({ user: 900000, system: 600000 }, 1_000_000), 150);
  assert.strictEqual(botStatus.cpuPercentFrom({ user: 1000, system: 0 }, 0), null);
  assert.strictEqual(botStatus.cpuPercentFrom(null, 1000), 0);
});

test('label angka kosong tidak berubah jadi nol', () => {
  assert.strictEqual(botStatus.msLabel(null), '—');
  assert.strictEqual(botStatus.msLabel(4.24), '4.2 ms');
  assert.strictEqual(botStatus.msLabel(118.4), '118 ms');
  assert.strictEqual(botStatus.percentLabel(null), '—');
  assert.strictEqual(botStatus.percentLabel(12.34), '12.3%');
  assert.strictEqual(botStatus.percentLabel(5.6, 0), '6%');
});

test('status gateway dan presence dipetakan ke teks', () => {
  assert.strictEqual(botStatus.gatewayStatusLabel(0), 'READY');
  assert.strictEqual(botStatus.gatewayStatusLabel(2), 'RECONNECTING');
  assert.strictEqual(botStatus.gatewayStatusLabel(8), 'RESUMING');
  assert.strictEqual(botStatus.gatewayStatusLabel(99), 'STATUS_99');
  assert.strictEqual(botStatus.gatewayStatusLabel(undefined), 'UNKNOWN');
  assert.strictEqual(botStatus.presenceLabel('dnd'), 'DND');
  assert.strictEqual(botStatus.presenceLabel('idle'), 'Idle');
  assert.strictEqual(botStatus.presenceLabel('apa-saja'), 'Unknown');
});

test('kesehatan event loop memakai ambang lag', () => {
  assert.strictEqual(botStatus.eventLoopHealth(2, 0.03).status, 'healthy');
  assert.strictEqual(botStatus.eventLoopHealth(40, 0.1).status, 'degraded');
  assert.strictEqual(botStatus.eventLoopHealth(400, 0.9).status, 'disconnected');
  assert.strictEqual(botStatus.eventLoopHealth(null, null).status, 'unknown');
});

test('status keseluruhan mengambil yang terburuk', () => {
  assert.strictEqual(botStatus.overallStatus({
    a: { status: 'healthy' }, b: { status: 'healthy' },
  }), 'healthy');
  assert.strictEqual(botStatus.overallStatus({
    a: { status: 'healthy' }, b: { status: 'degraded' },
  }), 'degraded');
  assert.strictEqual(botStatus.overallStatus({
    a: { status: 'degraded' }, b: { status: 'disconnected' },
  }), 'disconnected');
  assert.strictEqual(botStatus.overallStatus({
    a: { status: 'unknown' }, b: { status: 'unknown' },
  }), 'unknown');
});

test('collectMetrics memisahkan WebSocket dan REST serta menjumlahkan member', async () => {
  const metrics = await botStatus.collectMetrics({
    client: fakeClient(), sampleMs: 5, deps: stubDeps(),
  });
  assert.strictEqual(metrics.connection.wsPing, 42);
  assert.strictEqual(metrics.connection.restLatencyMs, 118.4);
  assert.strictEqual(metrics.connection.gateway, 'READY');
  assert.strictEqual(metrics.connection.shardId, 0);
  assert.strictEqual(metrics.connection.shardCount, 1);
  assert.strictEqual(metrics.stats.guilds, 2);
  // Total user = jumlah memberCount server, bukan hasil fetch member.
  assert.strictEqual(metrics.stats.users, 165);
  assert.strictEqual(metrics.stats.cachedUsers, 2);
  assert.strictEqual(metrics.stats.channels, 3);
  assert.strictEqual(metrics.stats.registeredCommands, registry.commandCount());
  assert.strictEqual(metrics.system.cpuPercent, 12.5);
  assert.strictEqual(metrics.system.lagMeanMs, 1.5);
  assert.strictEqual(metrics.health.database.status, 'healthy');
  assert.strictEqual(metrics.health.gateway.status, 'healthy');
});

test('collectMetrics tetap jalan saat database gagal', async () => {
  const metrics = await botStatus.collectMetrics({
    client: fakeClient(),
    sampleMs: 5,
    deps: stubDeps({ checkDatabase: async () => { throw new Error('db mati'); } }),
  });
  assert.strictEqual(metrics.health.database.status, 'disconnected');
  const embed = botStatus.buildStatusEmbed(metrics);
  assert.match(fieldValue(embed, 'Kesehatan'), /Database\*\* — Disconnected/);
  assert.strictEqual(embed.data.color, botStatus.COLORS.disconnected);
});

test('collectMetrics tidak melempar saat client tidak tersedia', async () => {
  const metrics = await botStatus.collectMetrics({ client: null, sampleMs: 5, deps: stubDeps() });
  assert.strictEqual(metrics.connection.wsPing, null);
  assert.strictEqual(metrics.stats.guilds, null);
  assert.strictEqual(metrics.health.gateway.status, 'unknown');
  const embed = botStatus.buildStatusEmbed(metrics);
  assert.match(fieldValue(embed, 'Koneksi'), /WebSocket `—`/);
  assert.match(fieldValue(embed, 'Statistik'), /Server `—`/);
});

test('embed memuat lima bagian dengan judul dan footer Dragneel', async () => {
  const metrics = await botStatus.collectMetrics({ client: fakeClient(), sampleMs: 5, deps: stubDeps() });
  const embed = botStatus.buildStatusEmbed(metrics);
  assert.match(embed.data.title, /DRAGNEEL • BOT STATUS/);
  assert.strictEqual(embed.data.footer.text, 'Dragneel • Bot Status');
  assert.ok(embed.data.timestamp, 'timestamp refresh harus ada');
  assert.strictEqual(embed.data.fields.length, 5);
  const names = embed.data.fields.map(f => f.name).join(' | ');
  for (const part of ['Bot', 'Koneksi', 'Statistik', 'Sistem', 'Kesehatan']) {
    assert.ok(names.includes(part), `bagian ${part} hilang`);
  }
  assert.strictEqual(embed.data.thumbnail.url, 'https://cdn.discordapp.com/avatars/1/a.png');
  assert.match(fieldValue(embed, 'Sistem'), /RSS `128\.0 MB` • Heap `40\.0 MB\/64\.0 MB` • External `8\.0 MB`/);
  assert.match(fieldValue(embed, 'Sistem'), /CPU `12\.5%`/);
  assert.match(fieldValue(embed, 'Sistem'), new RegExp('Node `' + process.version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '`'));
  assert.match(fieldValue(embed, 'Koneksi'), /WebSocket `42 ms`/);
  assert.match(fieldValue(embed, 'Koneksi'), /REST API `118 ms`/);
});

test('embed tidak membocorkan token atau hostname', async () => {
  process.env.DISCORD_TOKEN = 'token-rahasia-jangan-tampil';
  const metrics = await botStatus.collectMetrics({ client: fakeClient(), sampleMs: 5, deps: stubDeps() });
  const json = JSON.stringify(botStatus.buildStatusEmbed(metrics).data);
  assert.ok(!json.includes('token-rahasia-jangan-tampil'));
  assert.ok(!json.includes('DISCORD_TOKEN'));
  assert.ok(!json.includes(os.hostname()), 'hostname tidak boleh ikut tampil');
});

test('uptime sesi ikut reset saat sesi baru dimulai', async () => {
  const fresh = fakeClient({ uptime: null });
  botStatus.attach(fresh);
  const metrics = await botStatus.collectMetrics({ client: fresh, sampleMs: 5, deps: stubDeps() });
  assert.ok(Number.isFinite(metrics.bot.sessionUptimeMs));
  assert.ok(metrics.bot.sessionUptimeMs < 5000, 'sesi baru harus mulai dari nol');
});

test('recordCommand menghitung command yang dijalankan', async () => {
  botStatus.recordCommand('botinfo');
  botStatus.recordCommand('botinfo');
  botStatus.recordCommand('dex');
  const metrics = await botStatus.collectMetrics({ client: fakeClient(), sampleMs: 5, deps: stubDeps() });
  assert.strictEqual(metrics.stats.executedCommands, 3);
  assert.strictEqual(botStatus.state.executedByCommand.get('botinfo'), 2);
  botStatus.reset();
  const after = await botStatus.collectMetrics({ client: fakeClient(), sampleMs: 5, deps: stubDeps() });
  assert.strictEqual(after.stats.executedCommands, 0, 'restart bot mengosongkan hitungan');
});

test('tombol refresh memakai customId dan label yang benar', () => {
  const row = botStatus.buildRefreshRow();
  const button = row.components[0].data;
  assert.strictEqual(button.custom_id, 'botinfo:refresh');
  assert.strictEqual(button.label, 'Refresh Status');
  assert.strictEqual(button.style, 2);
  assert.strictEqual(botStatus.isButton('botinfo:refresh'), true);
  assert.strictEqual(botStatus.isButton('botinfo:refresh:1'), false);
});

test('refresh mengedit pesan yang sama, bukan mengirim pesan baru', async () => {
  const interaction = fakeInteraction('user-1');
  await botStatus.handleButton(interaction, {
    client: fakeClient(), sampleMs: 5, deps: stubDeps(),
  });
  assert.deepStrictEqual(interaction.calls[0], 'deferUpdate');
  const edit = interaction.calls.find(call => call.type === 'editReply');
  assert.ok(edit, 'harus memakai editReply');
  assert.strictEqual(edit.payload.embeds.length, 1);
  assert.strictEqual(edit.payload.components.length, 1);
  assert.ok(!interaction.calls.some(call => call.type === 'reply'), 'tidak boleh reply baru');
});

test('refresh dibatasi per pengguna tanpa mengganggu pengguna lain', async () => {
  const first = fakeInteraction('user-1');
  await botStatus.handleButton(first, { client: fakeClient(), sampleMs: 5, deps: stubDeps() });
  const second = fakeInteraction('user-1');
  await botStatus.handleButton(second, { client: fakeClient(), sampleMs: 5, deps: stubDeps() });
  assert.ok(!second.calls.includes('deferUpdate'));
  const throttle = second.calls.find(call => call.type === 'reply');
  assert.ok(throttle, 'klik kedua harus dijawab ephemeral');
  assert.match(throttle.payload.content, /Tunggu \d+ detik/);

  const other = fakeInteraction('user-2');
  await botStatus.handleButton(other, { client: fakeClient(), sampleMs: 5, deps: stubDeps() });
  assert.ok(other.calls.includes('deferUpdate'), 'pengguna lain tetap bisa refresh');
});

test('refresh yang gagal menjawab dengan pesan ephemeral', async () => {
  const interaction = fakeInteraction('user-9');
  await botStatus.handleButton(interaction, {
    client: fakeClient(),
    sampleMs: 5,
    // Kegagalan tak terduga di luar metrik yang sudah diisolasi.
    deps: stubDeps({ memoryUsage: () => { throw new Error('memori tidak terbaca'); } }),
  });
  const followUp = interaction.calls.find(call => call.type === 'followUp');
  assert.ok(followUp, 'kegagalan harus dilaporkan');
  assert.strictEqual(followUp.payload.flags, 64);
});

test('padanan prefix menerima botinfo dan aliasnya', () => {
  for (const content of ['d botinfo', 'd bi', 'd botstatus', 'd BOTINFO']) {
    assert.ok(botinfo.parsePrefixInput(content, 'd'), `${content} harus dikenali`);
  }
  for (const content of ['d ping', 'd dex snail', 'x botinfo', 'd', 'botinfo']) {
    assert.strictEqual(botinfo.parsePrefixInput(content, 'd'), null, `${content} tidak boleh cocok`);
  }
  // Prefix server dipakai apa adanya.
  assert.ok(botinfo.parsePrefixInput('!bi', '!'));
});

test('handlePrefix mengirim panel yang sama dengan tombol refresh', async () => {
  const sent = [];
  const message = { client: fakeClient(), reply: async () => { throw new Error('tidak boleh dipakai'); } };
  await botinfo.handlePrefix(message, { send: payload => { sent.push(payload); } });
  assert.strictEqual(sent.length, 1);
  assert.match(sent[0].embeds[0].data.title, /DRAGNEEL • BOT STATUS/);
  assert.strictEqual(sent[0].components[0].components[0].data.custom_id, 'botinfo:refresh');
});

test('handlePrefix tetap membalas saat pengumpulan metrik gagal', async () => {
  const sent = [];
  const message = {
    client: { get user() { throw new Error('client rusak'); } },
    reply: async () => {},
  };
  await botinfo.handlePrefix(message, { send: payload => { sent.push(payload); } });
  assert.strictEqual(sent.length, 1);
  assert.match(sent[0].content, /Gagal mengambil status bot/);
});

test('dispatcher prefix merutekan botinfo', async () => {
  const { handlePrefixCommand } = require('../src/commands/prefix');
  const sent = [];
  const message = {
    guildId: 'guild-test-botinfo',
    guild: { ownerId: 'owner-1' },
    author: { id: 'user-1', bot: false },
    member: { permissions: { has: () => false } },
    content: 'd bi',
    client: fakeClient(),
    reply: async payload => { sent.push(payload); return payload; },
  };
  await handlePrefixCommand(message, {}, { send: (m, payload) => { sent.push(payload); } });
  assert.strictEqual(sent.length, 1);
  assert.match(sent[0].embeds[0].data.title, /DRAGNEEL • BOT STATUS/);
});

test('command /botinfo terdaftar bersama command lain', () => {
  assert.strictEqual(botinfo.data.name, 'botinfo');
  assert.ok(registry.SLASH_COMMANDS.includes(botinfo));
  const names = registry.SLASH_COMMANDS.map(command => command.data.name);
  assert.deepStrictEqual([...new Set(names)], names, 'tidak boleh ada nama command ganda');
  assert.strictEqual(registry.commandCount(), names.length);
});
