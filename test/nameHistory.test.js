const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

let tempDir;
let originalCwd;

beforeEach(() => {
  originalCwd = process.cwd();
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'name-history-'));
  process.chdir(tempDir);
  for (const key of Object.keys(require.cache)) {
    if (key.includes('/src/')) delete require.cache[key];
  }
});

afterEach(() => {
  process.chdir(originalCwd);
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe('name history storage', () => {
  it('merekam username dan nama server, tidak duplikat', () => {
    const store = require('../src/utils/nameHistoryStorage');
    store.recordName('g', 'u', 'username', 'Ani');
    store.recordName('g', 'u', 'username', 'Ani');
    store.recordName('g', 'u', 'username', 'Ani2');
    store.recordName('g', 'u', 'server', 'Ani Server');
    const rows = store.getHistory('g', 'u');
    assert.equal(rows.filter(r => r.type === 'username').length, 2);
    assert.equal(rows.filter(r => r.type === 'server').length, 1);
  });

  it('recordMessage mencatat username + nama server', () => {
    const store = require('../src/utils/nameHistoryStorage');
    store.recordMessage({ guildId: 'g', author: { id: 'u2', username: 'Budi', bot: false }, member: { displayName: 'BudiS' } });
    const rows = store.getHistory('g', 'u2');
    assert.deepEqual(rows.map(r => r.value).sort(), ['Budi', 'BudiS']);
  });
});

describe('name history command', () => {
  it('menampilkan riwayat sendiri dalam Components V2', async () => {
    const store = require('../src/utils/nameHistoryStorage');
    const { handleNameHistoryCommand } = require('../src/commands/nameHistory');
    store.recordName('g', 'u1', 'username', 'Ani');
    const sent = [];
    const message = {
      guildId: 'g',
      author: { id: 'u1', username: 'Ani' },
      member: { permissions: { has: () => false } },
      client: { users: { fetch: async () => ({ username: 'Ani' }) } },
    };
    await handleNameHistoryCommand(message, [], 'd', { send: (m, payload) => sent.push(payload) });
    assert.ok(sent[0].flags & 32768);
    assert.ok(sent[0].components[0].toJSON().components[0].content.includes('Ani'));
  });

  it('menolak melihat user lain tanpa admin', async () => {
    const { handleNameHistoryCommand } = require('../src/commands/nameHistory');
    const sent = [];
    const message = {
      guildId: 'g',
      author: { id: 'u1', username: 'Ani' },
      member: { permissions: { has: () => false } },
      client: { users: { fetch: async () => ({ username: 'Other' }) } },
    };
    await handleNameHistoryCommand(message, ['123456789012345678'], 'd', { send: (m, payload) => sent.push(payload) });
    assert.match(sent[0].content, /hanya bisa melihat riwayat namamu sendiri/);
  });

  it('admin boleh melihat user lain', async () => {
    const { handleNameHistoryCommand } = require('../src/commands/nameHistory');
    const sent = [];
    const message = {
      guildId: 'g',
      author: { id: 'u1', username: 'Ani' },
      member: { permissions: { has: () => true } },
      client: { users: { fetch: async () => ({ username: 'Other' }) } },
    };
    await handleNameHistoryCommand(message, ['123456789012345678'], 'd', { send: (m, payload) => sent.push(payload) });
    assert.ok(sent[0].components);
  });
});
