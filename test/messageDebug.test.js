const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const debug = require('../src/services/messageDebug');
const storage = require('../src/utils/messageDebugStorage');
const { handleDebugCommand } = require('../src/commands/messageDebug');

let tempDir;
beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'message-debug-'));
  process.chdir(tempDir);
  debug.clear('g1');
});
afterEach(() => {
  process.chdir(ROOT);
  fs.rmSync(tempDir, { recursive: true, force: true });
});

const USER = '111111111111111111';
const OTHER_USER = '333333333333333333';
const CHANNEL = '222222222222222222';
const OTHER_CHANNEL = '444444444444444444';

function message({ id = 'm1', content = 'hello', authorId = USER, channelId = CHANNEL, guildId = 'g1' } = {}) {
  const data = {
    id,
    content,
    guildId,
    channelId,
    author: { id: authorId, bot: false },
    embeds: [{ title: 'Embed' }],
    components: [{ type: 17, components: [{ type: 10, content: 'V2' }] }],
    attachments: [{ id: 'a1', url: 'https://example.test/a.png' }],
  };
  return { ...data, toJSON: () => data };
}

function replyTarget() {
  const replies = [];
  return {
    replies,
    message: {
      guildId: 'g1',
      author: { id: 'dev' },
      reply: async payload => { replies.push(payload); return payload; },
    },
  };
}

test('merekam create, update, dan delete sesuai target/channel', async () => {
  storage.setConfig('g1', { enabled: true, targets: [USER], channels: [CHANNEL], format: 'json', limit: 10 });
  const first = message();
  assert.equal(await debug.handleCreate(first), true);
  assert.equal(await debug.handleUpdate(first, message({ content: 'edited' })), true);
  assert.equal(await debug.handleDelete(first), true);

  const result = debug.dump('g1');
  const rows = JSON.parse(result.content);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map(row => row.event), ['create', 'update', 'delete']);
  assert.equal(rows[1].previous.content, 'hello');
  assert.equal(rows[1].message.content, 'edited');
  assert.equal(result.format, 'json');
});

test('dump jsonfull menyertakan latestByMessage', async () => {
  storage.setConfig('g1', { enabled: true, targets: [USER], channels: [CHANNEL], format: 'json', limit: 10 });
  const first = message({ id: 'm1', content: 'old' });
  await debug.handleCreate(first);
  await debug.handleUpdate(first, message({ id: 'm1', content: 'new' }));
  await debug.handleCreate(message({ id: 'm2', content: 'other' }));

  const result = debug.dump('g1', { format: 'jsonfull' });
  const payload = JSON.parse(result.content);
  assert.ok(Array.isArray(payload.entries));
  assert.equal(payload.entries.length, 3);
  assert.equal(payload.entries[0].message.content, 'old');
  const latest = Object.fromEntries(payload.latestByMessage.map(entry => [entry.message.id, entry.message.content]));
  assert.equal(latest.m1, 'new');
  assert.equal(latest.m2, 'other');
  assert.equal(result.format, 'jsonfull');
});

test('filter target dan channel bekerja', async () => {
  storage.setConfig('g1', { enabled: true, targets: [USER], channels: [CHANNEL], limit: 10 });
  assert.equal(await debug.handleCreate(message({ authorId: OTHER_USER })), false);
  assert.equal(await debug.handleCreate(message({ channelId: OTHER_CHANNEL })), false);
  storage.updateConfig('g1', config => ({ ...config, enabled: false }));
  assert.equal(await debug.handleCreate(message()), false);
});

test('dump txt memakai output yang bisa dibaca', async () => {
  storage.setConfig('g1', { enabled: true, limit: 10 });
  await debug.handleCreate(message());
  const result = debug.dump('g1', { format: 'txt' });
  assert.match(result.content, /event: 'create'/);
  assert.equal(result.format, 'txt');
  assert.match(result.filename, /\.txt$/);
});

test('command debug hanya untuk developer', async () => {
  const target = replyTarget();
  await handleDebugCommand(target.message, ['on'], 'd', { isDeveloper: () => false });
  assert.match(target.replies[0].content, /hanya untuk developer/);
  assert.equal(storage.getConfig('g1').enabled, false);
});

test('command developer bisa mengatur target/channel dan mengirim file', async () => {
  const target = replyTarget();
  const deps = { isDeveloper: () => true };
  await handleDebugCommand(target.message, ['on'], 'd', deps);
  await handleDebugCommand(target.message, ['target', 'add', `<@${USER}>`], 'd', deps);
  await handleDebugCommand(target.message, ['channel', 'add', `<#${CHANNEL}>`], 'd', deps);
  const config = storage.getConfig('g1');
  assert.equal(config.enabled, true);
  assert.deepEqual(config.targets, [USER]);
  assert.deepEqual(config.channels, [CHANNEL]);

  await debug.handleCreate(message());
  await handleDebugCommand(target.message, ['dump', 'json'], 'd', deps);
  const last = target.replies[target.replies.length - 1];
  assert.equal(last.files.length, 1);
  assert.match(last.content, /1 record/);
});

test('stats melaporkan jumlah pesan yang berhasil direkam', async () => {
  storage.setConfig('g1', { enabled: true, limit: 10 });
  const first = message({ id: 'm1' });
  await debug.handleCreate(first);
  await debug.handleUpdate(first, message({ id: 'm1', content: 'edit' }));
  await debug.handleDelete(message({ id: 'm2' }));
  await debug.handleCreate(message({ id: 'm3', channelId: OTHER_CHANNEL }));

  const stats = debug.stats('g1');
  assert.equal(stats.total, 4);
  assert.equal(stats.uniqueMessages, 3, 'm1 dihitung sekali walau create + update');
  assert.deepEqual(stats.byEvent, { create: 2, update: 1, delete: 1 });
  assert.deepEqual(stats.channels, [
    { id: CHANNEL, count: 3 },
    { id: OTHER_CHANNEL, count: 1 },
  ]);
  assert.ok(stats.lastCapturedAt, 'waktu rekaman terakhir diisi');
  assert.equal(stats.enabled, true);
  assert.equal(stats.limit, 10);
  assert.equal(stats.full, false);
});

test('stats kosong saat debug belum menangkap apa pun', () => {
  const stats = debug.stats('g1');
  assert.equal(stats.total, 0);
  assert.equal(stats.uniqueMessages, 0);
  assert.deepEqual(stats.byEvent, { create: 0, update: 0, delete: 0 });
  assert.deepEqual(stats.channels, []);
  assert.equal(stats.lastCapturedAt, null);
  assert.equal(stats.filteredOut, 0);
});

test('stats menandai batas record tercapai dan menghitung pesan yang difilter', async () => {
  storage.setConfig('g1', { enabled: true, targets: [USER], limit: 2 });
  await debug.handleCreate(message({ id: 'm1' }));
  await debug.handleCreate(message({ id: 'm2' }));
  await debug.handleCreate(message({ id: 'm3' }));
  await debug.handleCreate(message({ id: 'm4', authorId: OTHER_USER }));

  const stats = debug.stats('g1');
  assert.equal(stats.total, 2, 'record lama dibuang sesuai limit');
  assert.equal(stats.full, true);
  assert.equal(stats.filteredOut, 1, 'pesan dari author lain tidak lolos filter');
});

test('clear mengosongkan stats juga', async () => {
  storage.setConfig('g1', { enabled: true, limit: 10 });
  await debug.handleCreate(message());
  debug.clear('g1');
  const stats = debug.stats('g1');
  assert.equal(stats.total, 0);
  assert.equal(stats.filteredOut, 0);
  assert.equal(stats.lastCapturedAt, null);
});
