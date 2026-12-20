const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const CHANNEL_ID = '1583823218123477114';
let tempDir;

function load() {
  return {
    monitoring: require('../src/services/serverMonitoring'),
    store: require('../src/utils/serverMonitoringStorage'),
  };
}

function resetModules() {
  for (const key of Object.keys(require.cache)) {
    if (key.includes('serverMonitoring') || key.includes('serverMonitorEmoji')) delete require.cache[key];
  }
}

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dragneel-monitor-'));
  process.chdir(tempDir);
  resetModules();
  process.env.SERVER_MONITOR_CHANNEL_ID = CHANNEL_ID;
});

afterEach(() => {
  try { load().store.close(); } catch { /* ignore */ }
  resetModules();
  delete process.env.SERVER_MONITOR_CHANNEL_ID;
  fs.rmSync(tempDir, { recursive: true, force: true });
});

function fakeChannel({ canSend = true } = {}) {
  const sent = [];
  let failures = 0;
  return {
    id: CHANNEL_ID,
    sent,
    failNext(count = 1) { failures = count; },
    isTextBased: () => true,
    permissionsFor: () => ({ has: () => canSend }),
    send: async payload => {
      if (failures > 0) {
        failures -= 1;
        const error = new Error('rate limited');
        error.retryAfter = 1;
        throw error;
      }
      sent.push(payload);
      return { id: 'msg-' + sent.length };
    },
  };
}

function fakeGuild(id, overrides = {}) {
  return {
    id,
    name: 'Server ' + id,
    memberCount: 100,
    ownerId: 'owner-' + id,
    createdAt: new Date('2024-01-01T00:00:00Z'),
    joinedAt: new Date('2026-12-20T00:00:00Z'),
    available: true,
    members: { cache: new Map() },
    fetchOwner: async () => ({ user: { tag: 'owner#0001' } }),
    ...overrides,
  };
}

function fakeEmoji(name, id) {
  return { id, name, toString: () => `<:${name}:${id}>` };
}

function fakeClient({ guilds = [], channel, appEmojis = [], withApplication = false } = {}) {
  const cache = new Map(guilds.map(guild => [guild.id, guild]));
  const created = [];
  const store = new Map(appEmojis.map(emoji => [emoji.name, emoji]));
  let nextId = 9000;
  const client = {
    user: { id: 'bot-user' },
    guilds: { cache },
    channels: {
      cache: new Map(channel ? [[channel.id, channel]] : []),
      fetch: async () => channel ?? null,
    },
  };
  // Tanpa `withApplication`, klien menyerupai bot yang belum punya emoji
  // aplikasi: embed harus tetap tampil polos.
  if (withApplication) {
    client.application = {
      emojis: {
        created,
        fetch: async () => store,
        create: async ({ name }) => {
          const emoji = fakeEmoji(name, String(++nextId));
          created.push(name);
          store.set(name, emoji);
          return emoji;
        },
      },
    };
  }
  return client;
}

function titles(channel) {
  return channel.sent.map(payload => payload.embeds[0].data.title);
}

function fast(monitoring) {
  monitoring.configure({ batchDelayMs: 0, sendGapMs: 0, retryBaseMs: 0 });
}

describe('server monitoring · embed', () => {
  it('membuat embed NEW SERVER lengkap dengan statistik dan footer', () => {
    const { monitoring } = load();
    const embed = monitoring.buildEmbed('new', {
      guildId: '123456789',
      guildName: 'Example Server',
      ownerId: '987654321',
      ownerTag: 'owner#0001',
      memberCount: 100,
      guildCreatedAt: Date.UTC(2024, 0, 1),
      joinedAt: Date.UTC(2026, 11, 20),
    }, { active: 3, total: 4, left: 1, new: 2 }).data;

    assert.equal(embed.title, 'NEW SERVER');
    assert.equal(embed.color, 0x57f287);
    assert.equal(embed.footer.text, 'Dragneel Server Monitoring System');
    const names = embed.fields.map(field => field.name);
    assert.deepEqual(names, [
      'Server Name', 'Server ID', 'Members', 'Owner', 'Owner ID',
      'Server Created', 'Dragneel Joined', 'Statistik Server',
    ]);
    assert.match(embed.fields.at(-1).value, /Aktif: \*\*3\*\*/);
    assert.match(embed.fields.at(-1).value, /Pernah bergabung: \*\*4\*\*/);
  });

  it('membedakan EXISTING, REJOINED, dan LEFT', () => {
    const { monitoring } = load();
    const record = {
      guildId: '1',
      guildName: 'S',
      ownerId: '2',
      ownerTag: null,
      memberCount: 5,
      guildCreatedAt: Date.UTC(2024, 0, 1),
      joinedAt: Date.UTC(2026, 11, 20),
      leftAt: Date.UTC(2026, 11, 21),
    };
    assert.equal(monitoring.buildEmbed('existing', record, {}).data.title, 'EXISTING SERVER');
    assert.equal(monitoring.buildEmbed('rejoined', record, {}).data.title, 'REJOINED SERVER');
    assert.ok(monitoring.buildEmbed('rejoined', record, {}).data.fields.some(f => f.name === 'Rejoined At'));

    const left = monitoring.buildEmbed('left', record, {}).data;
    assert.equal(left.title, 'SERVER LEFT');
    assert.deepEqual(left.fields.slice(0, 5).map(f => f.name), [
      'Server Name', 'Server ID', 'Last Known Members', 'Owner', 'Left Date',
    ]);
  });
});

describe('server monitoring · storage', () => {
  it('menyimpan status, statistik, dan riwayat keluar', () => {
    const { store } = load();
    store.saveGuild({ guildId: 'g1', guildName: 'A', memberCount: 10, joinedAt: 1000, status: 'active' });
    store.saveGuild({ guildId: 'g2', guildName: 'B', memberCount: 20, joinedAt: 2000, status: 'active' });
    store.finishReport('g1', 'new');
    store.finishReport('g2', 'existing');
    assert.deepEqual(store.stats(), { total: 2, active: 2, left: 0, new: 1 });

    store.markLeft('g2', 5000);
    const g2 = store.getGuild('g2');
    assert.equal(g2.status, 'left');
    assert.equal(g2.leftAt, 5000);
    assert.deepEqual(store.stats(), { total: 2, active: 1, left: 1, new: 1 });

    // Rejoin tidak boleh mengubah first_event, jadi statistik "baru" tetap 1.
    store.saveGuild({ guildId: 'g2', guildName: 'B2', memberCount: 25, joinedAt: 9000, status: 'active', firstEvent: 'new' });
    const rejoin = store.getGuild('g2');
    assert.equal(rejoin.status, 'active');
    assert.equal(rejoin.firstEvent, 'existing');
    assert.equal(rejoin.leftAt, null);
  });

  it('menandai laporan tertunda agar bisa dicoba ulang', () => {
    const { store } = load();
    store.saveGuild({ guildId: 'g1', guildName: 'A', joinedAt: 1, status: 'active' });
    store.beginReport('g1', 'new', { guildId: 'g1', guildName: 'A', joinedAt: 1, status: 'active' });
    assert.equal(store.getGuild('g1').pendingEvent, 'new');
    assert.equal(store.getGuild('g1').lastReportedAt, null);

    store.finishReport('g1', 'new');
    const row = store.getGuild('g1');
    assert.equal(row.pendingEvent, null);
    assert.equal(row.lastEvent, 'new');
    assert.equal(row.reportCount, 1);
    assert.ok(row.firstReportedAt > 0);
  });
});

describe('server monitoring · sinkronisasi awal', () => {
  it('melaporkan server lama sebagai EXISTING dan tidak mengulanginya', async () => {
    const { monitoring, store } = load();
    fast(monitoring);
    const channel = fakeChannel();
    const client = fakeClient({ guilds: [fakeGuild('1'), fakeGuild('2'), fakeGuild('3')], channel });

    const first = await monitoring.start(client);
    assert.equal(first.reported, 3);
    assert.deepEqual(titles(channel), ['EXISTING SERVER', 'EXISTING SERVER', 'EXISTING SERVER']);
    assert.ok(store.getState(monitoring.SYNC_STATE_KEY));
    assert.equal(store.stats().total, 3);

    // Simulasi restart: state modul dibuang, database tetap.
    monitoring.reset();
    monitoring.attachClient(client);
    const second = await monitoring.initialSync();
    assert.equal(second.reported, 0);
    assert.equal(second.skipped, 3);
    assert.equal(channel.sent.length, 3);
  });

  it('mengirim laporan tertunda dari run sebelumnya dengan status aslinya', async () => {
    const { monitoring, store } = load();
    fast(monitoring);
    const broken = fakeChannel({ canSend: false });
    const client = fakeClient({ guilds: [fakeGuild('7')], channel: broken });

    const failed = await monitoring.start(client);
    assert.equal(failed.failed, 1);
    assert.equal(broken.sent.length, 0);
    assert.equal(store.getGuild('7').pendingEvent, 'existing');

    const healthy = fakeChannel();
    const retry = await monitoring.initialSync(fakeClient({ guilds: [fakeGuild('7')], channel: healthy }));
    assert.equal(retry.reported, 1);
    assert.deepEqual(titles(healthy), ['EXISTING SERVER']);
    assert.equal(store.getGuild('7').pendingEvent, null);
  });

  it('menghormati batch dan tetap jalan tanpa guild', async () => {
    const { monitoring } = load();
    monitoring.configure({ batchDelayMs: 0, sendGapMs: 0, batchSize: 2 });
    const channel = fakeChannel();
    const client = fakeClient({ guilds: ['1', '2', '3', '4', '5'].map(id => fakeGuild(id)), channel });
    const result = await monitoring.start(client);
    assert.equal(result.reported, 5);
    assert.equal(channel.sent.length, 5);

    const empty = await monitoring.initialSync(fakeClient({ channel }));
    assert.equal(empty.reported, 0);
  });
});

describe('server monitoring · event guild', () => {
  it('melaporkan NEW SERVER sekali walau event dikirim ganda', async () => {
    const { monitoring } = load();
    fast(monitoring);
    const channel = fakeChannel();
    const client = fakeClient({ channel });
    monitoring.attachClient(client);

    const guild = fakeGuild('42');
    const first = await monitoring.handleGuildCreate(guild);
    assert.equal(first.event, 'new');
    const duplicate = await monitoring.handleGuildCreate(guild);
    assert.equal(duplicate.skipped, true);
    assert.deepEqual(titles(channel), ['NEW SERVER']);
  });

  it('server yang keluar lalu masuk lagi dilaporkan REJOINED', async () => {
    const { monitoring, store } = load();
    fast(monitoring);
    const channel = fakeChannel();
    monitoring.attachClient(fakeClient({ channel }));

    await monitoring.handleGuildCreate(fakeGuild('9'));
    await monitoring.handleGuildDelete(fakeGuild('9'));
    const rejoin = await monitoring.handleGuildCreate(fakeGuild('9', { joinedAt: new Date('2026-12-21T00:00:00Z') }));

    assert.equal(rejoin.event, 'rejoined');
    assert.deepEqual(titles(channel), ['NEW SERVER', 'SERVER LEFT', 'REJOINED SERVER']);
    const row = store.getGuild('9');
    assert.equal(row.status, 'active');
    assert.equal(row.leftAt, null);
    assert.equal(store.stats().new, 1);
  });

  it('SERVER LEFT menyimpan riwayat dan tidak menghapus baris', async () => {
    const { monitoring, store } = load();
    fast(monitoring);
    const channel = fakeChannel();
    monitoring.attachClient(fakeClient({ channel }));

    await monitoring.handleGuildCreate(fakeGuild('5', { memberCount: 77 }));
    const result = await monitoring.handleGuildDelete(fakeGuild('5', { name: 'Server 5', memberCount: undefined }));

    assert.equal(result.event, 'left');
    const row = store.getGuild('5');
    assert.equal(row.status, 'left');
    assert.equal(row.guildName, 'Server 5');
    assert.equal(row.memberCount, 77);
    assert.ok(row.leftAt > 0);
    assert.deepEqual(store.stats(), { total: 1, active: 0, left: 1, new: 1 });
    assert.equal(channel.sent.at(-1).embeds[0].data.title, 'SERVER LEFT');
  });

  it('mengabaikan guildDelete saat Discord sedang gangguan', async () => {
    const { monitoring, store } = load();
    fast(monitoring);
    const channel = fakeChannel();
    monitoring.attachClient(fakeClient({ channel }));

    await monitoring.handleGuildCreate(fakeGuild('11'));
    const skipped = await monitoring.handleGuildDelete({ id: '11', available: false });
    assert.equal(skipped.skipped, true);
    assert.equal(store.getGuild('11').status, 'active');
    assert.equal(channel.sent.length, 1);
  });
});

describe('server monitoring · ketahanan', () => {
  it('tidak melempar error saat channel tidak ada atau izin kurang', async () => {
    const { monitoring, store } = load();
    fast(monitoring);

    monitoring.attachClient(fakeClient({}));
    const missing = await monitoring.handleGuildCreate(fakeGuild('1'));
    assert.equal(missing.sent, false);
    assert.equal(store.getGuild('1').pendingEvent, 'new');

    const noPermission = fakeChannel({ canSend: false });
    const client = fakeClient({ channel: noPermission });
    monitoring.reset();
    monitoring.attachClient(client);
    const denied = await monitoring.handleGuildCreate(fakeGuild('2'));
    assert.equal(denied.sent, false);
    assert.equal(noPermission.sent.length, 0);
  });

  it('mengulang pengiriman yang gagal sebentar lalu berhasil', async () => {
    const { monitoring } = load();
    fast(monitoring);
    const channel = fakeChannel();
    channel.failNext(2);
    monitoring.attachClient(fakeClient({ channel }));

    const result = await monitoring.handleGuildCreate(fakeGuild('3'));
    assert.equal(result.sent, true);
    assert.equal(channel.sent.length, 1);
  });

  it('berhenti dengan tenang bila semua percobaan gagal', async () => {
    const { monitoring, store } = load();
    fast(monitoring);
    const channel = fakeChannel();
    channel.failNext(10);
    monitoring.attachClient(fakeClient({ channel }));

    const result = await monitoring.handleGuildCreate(fakeGuild('4'));
    assert.equal(result.sent, false);
    assert.equal(store.getGuild('4').pendingEvent, 'new');
    assert.equal(store.getGuild('4').lastReportedAt, null);
  });

  it('sinkronisasi dan guildCreate bersamaan hanya menghasilkan satu laporan', async () => {
    const { monitoring } = load();
    fast(monitoring);
    const channel = fakeChannel();
    const guild = fakeGuild('21');
    const client = fakeClient({ guilds: [guild], channel });
    monitoring.attachClient(client);

    const [, created] = await Promise.all([
      monitoring.initialSync(),
      monitoring.handleGuildCreate(guild),
    ]);
    assert.ok(['existing', 'new'].includes(created.event ?? 'existing'));
    assert.equal(channel.sent.length, 1);
  });

  it('tetap melaporkan walau info owner gagal diambil', async () => {
    const { monitoring } = load();
    fast(monitoring);
    const channel = fakeChannel();
    monitoring.attachClient(fakeClient({ channel }));

    const guild = fakeGuild('31', {
      fetchOwner: async () => { throw new Error('Unknown Member'); },
    });
    const result = await monitoring.handleGuildCreate(guild);
    assert.equal(result.sent, true);
    const embed = channel.sent[0].embeds[0].data;
    const owner = embed.fields.find(field => field.name === 'Owner');
    assert.equal(owner.value, '<@owner-31>');
  });

  it('bisa dimatikan lewat env dan memakai channel dari env', async () => {
    const { monitoring } = load();
    assert.equal(monitoring.channelId(), CHANNEL_ID);
    process.env.SERVER_MONITOR_CHANNEL_ID = '999888777666555444';
    assert.equal(monitoring.channelId(), '999888777666555444');

    process.env.SERVER_MONITOR_ENABLED = '0';
    assert.equal(monitoring.isEnabled(), false);
    const result = await monitoring.start(fakeClient({ channel: fakeChannel() }));
    assert.equal(result.disabled, true);
    delete process.env.SERVER_MONITOR_ENABLED;
  });
});

describe('server monitoring · emoji kustom', () => {
  it('mengunggah emoji aplikasi lalu memakainya di embed tanpa unicode', async () => {
    const { monitoring } = load();
    const emoji = require('../src/services/serverMonitorEmoji');
    fast(monitoring);
    const channel = fakeChannel();
    const client = fakeClient({ guilds: [fakeGuild('1')], channel, withApplication: true });

    await monitoring.start(client);

    assert.deepEqual(client.application.emojis.created.sort(), [
      'srv_existing', 'srv_left', 'srv_new', 'srv_rejoin', 'srv_stats', 'srv_total',
    ]);
    assert.match(emoji.emoji('new'), /^<:srv_new:\d+>$/);

    const embed = channel.sent[0].embeds[0].data;
    assert.match(embed.title, /^<:srv_existing:\d+> EXISTING SERVER$/);
    assert.match(embed.fields.at(-1).name, /^<:srv_stats:\d+> Statistik Server$/);
    assert.match(embed.fields.at(-1).value, /<:srv_new:\d+> Baru:/);
    assert.doesNotMatch(JSON.stringify(embed), /[\u{1F000}-\u{1FAFF}]/u);

    const cache = JSON.parse(fs.readFileSync(path.join(tempDir, 'data', 'server-monitor-emojis.json'), 'utf8'));
    assert.match(cache.srv_new, /^<:srv_new:\d+>$/);
  });

  it('memakai emoji aplikasi yang sudah ada tanpa mengunggah ulang', async () => {
    const { monitoring } = load();
    const emoji = require('../src/services/serverMonitorEmoji');
    fast(monitoring);
    const channel = fakeChannel();
    const client = fakeClient({
      guilds: [fakeGuild('2')],
      channel,
      appEmojis: [fakeEmoji('srv_new', '777'), fakeEmoji('srv_existing', '778')],
      withApplication: true,
    });

    await monitoring.start(client);

    assert.equal(client.application.emojis.created.includes('srv_new'), false);
    assert.equal(emoji.emoji('new'), '<:srv_new:777>');
    assert.equal(emoji.emoji('existing'), '<:srv_existing:778>');
    assert.match(emoji.emoji('left'), /^<:srv_left:\d+>$/);
  });

  it('tidak mengunggah apa pun bila daftar emoji aplikasi gagal diambil', async () => {
    const { monitoring } = load();
    fast(monitoring);
    const channel = fakeChannel();
    const client = fakeClient({ guilds: [fakeGuild('4')], channel, withApplication: true });
    client.application.emojis.fetch = async () => { throw new Error('503 Service Unavailable'); };

    await monitoring.start(client);

    assert.equal(client.application.emojis.created.length, 0);
    assert.equal(channel.sent[0].embeds[0].data.title, 'EXISTING SERVER');
  });

  it('jatuh ke judul polos (bukan unicode) bila emoji tidak tersedia', async () => {
    const { monitoring } = load();
    const emoji = require('../src/services/serverMonitorEmoji');
    fast(monitoring);
    const channel = fakeChannel();
    const client = fakeClient({ guilds: [fakeGuild('3')], channel });

    await monitoring.start(client);

    assert.equal(emoji.emoji('new'), '');
    const embed = channel.sent[0].embeds[0].data;
    assert.equal(embed.title, 'EXISTING SERVER');
    assert.equal(embed.fields.at(-1).name, 'Statistik Server');
    assert.doesNotMatch(JSON.stringify(embed), /[\u{1F000}-\u{1FAFF}]/u);
  });
});
