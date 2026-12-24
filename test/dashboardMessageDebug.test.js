// API dashboard untuk panel Debug Pesan: hitungan pesan yang berhasil direkam.
const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

let tempDir;
let server;
let baseUrl;
const TOKEN = 't'.repeat(32);
const GUILD = 'guildA';
const CHANNEL = '222222222222222222';
const OTHER_CHANNEL = '444444444444444444';
const USER = '111111111111111111';
const OTHER_USER = '333333333333333333';

function resetModules() {
  for (const key of Object.keys(require.cache)) {
    if (key.includes('messageDebug') || key.includes(path.sep + 'dashboard' + path.sep + 'server.js')) delete require.cache[key];
  }
}

function fakeChannel(id) {
  return { id, name: 'channel-' + id, isTextBased: () => true, isThread: () => false, send: async () => {} };
}

const guilds = new Map([
  [GUILD, {
    id: GUILD,
    name: 'Guild A',
    channels: { cache: new Map([[CHANNEL, fakeChannel(CHANNEL)], [OTHER_CHANNEL, fakeChannel(OTHER_CHANNEL)]]) },
    roles: { cache: new Map() },
  }],
]);

function call(method, pathname, body) {
  return fetch(baseUrl + pathname, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + TOKEN },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function message({ id = 'm1', authorId = USER, channelId = CHANNEL } = {}) {
  const data = { id, content: 'halo', guildId: GUILD, channelId, author: { id: authorId, bot: false } };
  return { ...data, toJSON: () => data };
}

beforeEach(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'boss-tracker-dash-debug-'));
  process.chdir(tempDir);
  process.env.DASHBOARD_TOKEN = TOKEN;
  process.env.DASHBOARD_PORT = '0';
  resetModules();
  const { startDashboard } = require('../src/dashboard/server');
  server = startDashboard({ guilds: { cache: guilds } }, {});
  await new Promise(resolve => (server.listening ? resolve() : server.once('listening', resolve)));
  baseUrl = 'http://127.0.0.1:' + server.address().port;
});

afterEach(async () => {
  await new Promise(resolve => server.close(resolve));
  delete process.env.DASHBOARD_TOKEN;
  delete process.env.DASHBOARD_PORT;
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe('dashboard message debug stats', () => {
  it('melaporkan jumlah pesan yang berhasil di-debug', async () => {
    const debug = require('../src/services/messageDebug');
    const storage = require('../src/utils/messageDebugStorage');
    debug.clear(GUILD);
    storage.setConfig(GUILD, { enabled: true, limit: 50 });

    const first = message({ id: 'm1' });
    await debug.handleCreate(first);
    await debug.handleUpdate(first, message({ id: 'm1' }));
    await debug.handleDelete(message({ id: 'm2' }));

    const response = await call('GET', '/api/message-debug?guildId=' + GUILD);
    assert.strictEqual(response.status, 200);
    const data = await response.json();
    assert.strictEqual(data.recordCount, 3, 'recordCount lama tetap diisi');
    assert.strictEqual(data.stats.total, 3);
    assert.strictEqual(data.stats.uniqueMessages, 2, 'm1 dan m2 dihitung sekali');
    assert.deepStrictEqual(data.stats.byEvent, { create: 1, update: 1, delete: 1 });
    assert.deepStrictEqual(data.stats.channels, [{ id: CHANNEL, count: 3 }]);
    assert.ok(data.stats.lastCapturedAt, 'waktu rekaman terakhir diisi');
    assert.strictEqual(data.stats.enabled, true);
    assert.strictEqual(data.stats.limit, 50);
    assert.strictEqual(data.stats.full, false);
  });

  it('endpoint ringan hanya mengembalikan statistik', async () => {
    const debug = require('../src/services/messageDebug');
    const storage = require('../src/utils/messageDebugStorage');
    debug.clear(GUILD);
    storage.setConfig(GUILD, { enabled: true, limit: 50 });
    await debug.handleCreate(message());

    const response = await call('GET', '/api/message-debug/stats?guildId=' + GUILD);
    assert.strictEqual(response.status, 200);
    const stats = await response.json();
    assert.strictEqual(stats.total, 1);
    assert.strictEqual(stats.uniqueMessages, 1);
    assert.strictEqual(stats.settings, undefined, 'tidak ikut mengirim pengaturan');
    assert.strictEqual(stats.channels.length, 1, 'hanya ringkasan channel, bukan daftar channel server');
  });

  it('menghitung pesan yang tidak lolos filter', async () => {
    const debug = require('../src/services/messageDebug');
    const storage = require('../src/utils/messageDebugStorage');
    debug.clear(GUILD);
    storage.setConfig(GUILD, { enabled: true, targets: [USER], channels: [CHANNEL], limit: 50 });

    await debug.handleCreate(message({ id: 'm1', authorId: OTHER_USER }));
    await debug.handleCreate(message({ id: 'm2', channelId: OTHER_CHANNEL }));
    await debug.handleCreate(message({ id: 'm3' }));

    const stats = await (await call('GET', '/api/message-debug/stats?guildId=' + GUILD)).json();
    assert.strictEqual(stats.total, 1, 'hanya satu pesan yang cocok');
    assert.strictEqual(stats.filteredOut, 2);
  });

  it('menolak server yang tidak dikenal', async () => {
    const response = await call('GET', '/api/message-debug/stats?guildId=tidak-ada');
    assert.strictEqual(response.status, 404);
  });
});
