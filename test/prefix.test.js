const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

let tempDir;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'boss-tracker-prefix-'));
  process.chdir(tempDir);
  for (const key of Object.keys(require.cache)) {
    if (key.includes('utils' + path.sep + 'storage.js')) delete require.cache[key];
    if (key.includes('commands' + path.sep + 'prefix.js')) delete require.cache[key];
    if (key.includes('voiceStatus')) delete require.cache[key];
  }
});

afterEach(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe('prefix command handler', () => {
  function makeMessage(content, guildId = 'guild1', userId = 'user1', admin = false) {
    return {
      guildId,
      author: { id: userId, bot: false },
      content,
      member: {
        permissions: { has: flag => admin }
      },
      guild: { channels: { fetch: async () => ({ send: async () => {} }) }, roles: { fetch: async () => ({}) } },
      reply: async () => {}
    };
  }

  function makeDeps() {
    const calls = [];
    return {
      calls,
      send: async (m, payload) => { calls.push({ kind: 'send', content: payload.content, embeds: payload.embeds, components: payload.components }); },
      isAdmin: m => Boolean(m.member?.permissions?.has('x'))
    };
  }

  it('enables the Lucy counter per server via `s count on`', async () => {
    const { handlePrefixCommand } = require('../src/commands/prefix');
    const { getGuildSettings } = require('../src/utils/storage');
    const deps = makeDeps();
    await handlePrefixCommand(makeMessage('d s count on', 'guild1', 'user1', true), null, deps);
    assert.strictEqual(getGuildSettings('guild1').lucyCounter.enabled, true);
    assert.match(deps.calls[0].content, /diaktifkan/);
    // Server lain tidak ikut berubah.
    assert.strictEqual(getGuildSettings('guild2').lucyCounter.enabled, false, 'harus per server');
  });

  it('disables the counter via `s count off` and the `count` alias', async () => {
    const { handlePrefixCommand } = require('../src/commands/prefix');
    const { getGuildSettings, updateGuildSettings } = require('../src/utils/storage');
    updateGuildSettings('guild1', s => ({ ...s, lucyCounter: { ...s.lucyCounter, enabled: true } }));
    const deps = makeDeps();
    await handlePrefixCommand(makeMessage('d count off', 'guild1', 'user1', true), null, deps);
    assert.strictEqual(getGuildSettings('guild1').lucyCounter.enabled, false);
    assert.match(deps.calls[0].content, /dimatikan/);
  });

  it('rejects non-admin, non-developer members', async () => {
    const { handlePrefixCommand } = require('../src/commands/prefix');
    const { getGuildSettings } = require('../src/utils/storage');
    const deps = { ...makeDeps(), isAdmin: () => false, isDeveloper: () => false };
    await handlePrefixCommand(makeMessage('d s count on', 'guild1', 'user1', false), null, deps);
    assert.strictEqual(getGuildSettings('guild1').lucyCounter.enabled, false, 'tidak berubah');
    assert.match(deps.calls[0].content, /admin server atau developer/);
  });

  it('lets a developer toggle it even without moderator permission', async () => {
    const { handlePrefixCommand } = require('../src/commands/prefix');
    const { getGuildSettings } = require('../src/utils/storage');
    const deps = { ...makeDeps(), isAdmin: () => false, isDeveloper: () => true };
    await handlePrefixCommand(makeMessage('d s count on', 'guild1', 'user1', false), null, deps);
    assert.strictEqual(getGuildSettings('guild1').lucyCounter.enabled, true);
  });

  it('shows the current state when no on/off is given', async () => {
    const { handlePrefixCommand } = require('../src/commands/prefix');
    const { updateGuildSettings } = require('../src/utils/storage');
    updateGuildSettings('guild1', s => ({ ...s, lucyCounter: { ...s.lucyCounter, enabled: true } }));
    const deps = makeDeps();
    await handlePrefixCommand(makeMessage('d s count', 'guild1', 'user1', true), null, deps);
    assert.match(deps.calls[0].content, /sedang \*\*ON\*\*/);
  });

  it('handles notify alias', async () => {
    const { handlePrefixCommand } = require('../src/commands/prefix');
    const { getGuildSettings } = require('../src/utils/storage');
    const deps = makeDeps();
    await handlePrefixCommand(makeMessage('d boss notif dm'), null, deps);
    assert.strictEqual(getGuildSettings('guild1').userModes.user1, 'dm');
    assert.match(deps.calls[0].content, /DM pribadi/);
  });

  it('handles warn alias with seconds', async () => {
    const { handlePrefixCommand } = require('../src/commands/prefix');
    const { getGuildSettings } = require('../src/utils/storage');
    const deps = makeDeps();
    await handlePrefixCommand(makeMessage('d boss peringatan 300'), null, deps);
    assert.strictEqual(getGuildSettings('guild1').userWarnSeconds.user1, 300);
    assert.match(deps.calls[0].content, /5 menit/);
  });

  it('handles status alias and returns status text', async () => {
    const { handlePrefixCommand } = require('../src/commands/prefix');
    const deps = makeDeps();
    await handlePrefixCommand(makeMessage('d boss cek'), null, deps);
    assert.match(deps.calls[0].content, /Boss Tracker|Lucy|notifikasi/i);
  });

  it('handles menu alias with v2 components', async () => {
    const { handlePrefixCommand } = require('../src/commands/prefix');
    const deps = makeDeps();
    await handlePrefixCommand(makeMessage('d boss menu'), null, deps);
    const payload = deps.calls[0];
    assert.ok(payload.components.length > 0, 'should include component rows');
    const ids = payload.components.flatMap(r => r.components.map(c => c.data.custom_id));
    assert.ok(ids.some(id => id.startsWith('boss_notify_mode:')));
    assert.ok(ids.some(id => id.startsWith('boss_warn_select:')));
  });

  it('rejects non-admin for setup alias', async () => {
    const { handlePrefixCommand } = require('../src/commands/prefix');
    const deps = makeDeps();
    await handlePrefixCommand(makeMessage('d boss set #general @boss'), null, deps);
    assert.match(deps.calls[0].content, /moderator\/admin/);
  });

  it('rejects non-admin for server-on alias', async () => {
    const { handlePrefixCommand } = require('../src/commands/prefix');
    const deps = makeDeps();
    await handlePrefixCommand(makeMessage('d boss aktif'), null, deps);
    assert.match(deps.calls[0].content, /moderator\/admin/);
  });

  it('handles dm on alias', async () => {
    const { handlePrefixCommand } = require('../src/commands/prefix');
    const { getGuildSettings } = require('../src/utils/storage');
    const deps = makeDeps();
    await handlePrefixCommand(makeMessage('d boss nyalakan'), null, deps);
    assert.strictEqual(getGuildSettings('guild1').userModes.user1, 'both');
  });

  it('ignores non-boss messages', async () => {
    const { handlePrefixCommand } = require('../src/commands/prefix');
    const deps = makeDeps();
    await handlePrefixCommand(makeMessage('hello world'), null, deps);
    assert.strictEqual(deps.calls.length, 0);
  });

  it('uses a replied zoo message for compact dex mode', async () => {
    const { handlePrefixCommand } = require('../src/commands/prefix');
    const dexStore = require('../src/utils/animalDexStorage');
    const base = {
      nickname: null, rank: 'common', quantity: null, alias: null, points: null,
      sell: null, sacrifice: null, stats: { hp: 1, attack: 2 }, role: null,
      weapons: null, rarity: 'common', capturedTotal: null, imageUrl: null,
      statTokens: null, emojiName: null
    };
    dexStore.upsertAnimal({ ...base, nameKey: 'lawliet', name: 'lawliet' });
    dexStore.upsertAnimal({ ...base, nameKey: 'buaya', name: 'buaya' });
    const deps = makeDeps();
    const message = makeMessage('d dex -c');
    message.reference = { messageId: 'zoo-message' };
    message.channel = { messages: { fetch: async () => ({ content: 'Zoo: <:lawliet:1> <:buaya:2>' }) } };

    await handlePrefixCommand(message, null, deps);

    assert.strictEqual(deps.calls.length, 1);
    assert.match(deps.calls[0].embeds[0].data.description, /lawliet/);
    assert.match(deps.calls[0].embeds[0].data.description, /buaya/);
  });

  it('responds to ping with latency info', async () => {
    const { handlePrefixCommand } = require('../src/commands/prefix');
    const deps = makeDeps();
    await handlePrefixCommand(makeMessage('dping'), null, deps);
    assert.strictEqual(deps.calls.length, 1);
    assert.match(deps.calls[0].content, /Pong/);
    assert.match(deps.calls[0].content, /Roundtrip/);
  });

  it('responds to the ping short alias', async () => {
    const { handlePrefixCommand } = require('../src/commands/prefix');
    const deps = makeDeps();
    await handlePrefixCommand(makeMessage('dp'), null, deps);
    assert.match(deps.calls[0].content, /Pong/);
  });

  it('shows the admin section (including prefix command) to admins', async () => {
    const { handlePrefixCommand } = require('../src/commands/prefix');
    const deps = makeDeps();
    await handlePrefixCommand(makeMessage('d help', 'guild1', 'user1', true), null, deps);
    const names = deps.calls[0].embeds[0].data.fields.map(f => f.name);
    assert.ok(names.some(n => n.startsWith('⚙️')), 'bagian admin harus tampil untuk moderator');
    const text = deps.calls[0].embeds[0].data.fields.map(f => f.value).join('\n');
    assert.match(text, /prefix/);
  });

  it('shows a compact category overview instead of the full command list', async () => {
    const { handlePrefixCommand } = require('../src/commands/prefix');
    const deps = makeDeps();
    await handlePrefixCommand(makeMessage('d help', 'guild1', 'user1', false), null, deps);
    const fields = deps.calls[0].embeds[0].data.fields;
    assert.deepStrictEqual(
      fields.map(f => f.name),
      ['🐉 Boss Tracker', '🐾 Tim & Battle', '🎮 Game & Dex', '💬 Lucy & Reminder', '🛠️ Utilitas', '💖 Dukungan'],
    );
    assert.ok(fields.every(f => f.value.split('\n').length <= 4), 'tiap kategori tetap ringkas');
    assert.ok(fields.some(f => f.value.includes('`d team help`')), 'detail tim ditautkan');
    const values = deps.calls[0].components[0].components[0].options.map(o => o.data.value);
    assert.ok(values.includes('battle'), 'ada menu detail battle');
    assert.ok(!values.includes('admin'), 'menu admin tersembunyi dari anggota biasa');
  });

  it('menampilkan pengaturan prefix server di kategori utilitas', () => {
    const { helpCategoryEmbed } = require('../src/ui/helpPages');
    const embed = helpCategoryEmbed('d', 'utility').toJSON();
    const text = embed.fields.map(f => f.value).join('\n');
    assert.match(text, /`d s` \/ `d settings`/);
    assert.match(text, /`d prefix \[nilai\]`/);
    assert.match(text, /\/prefix/);
  });

  it('hides the admin section from regular members', async () => {
    const { handlePrefixCommand } = require('../src/commands/prefix');
    const deps = makeDeps();
    await handlePrefixCommand(makeMessage('d help', 'guild1', 'user1', false), null, deps);
    const names = deps.calls[0].embeds[0].data.fields.map(f => f.name);
    assert.ok(!names.some(n => n.startsWith('⚙️')), 'bagian admin tidak boleh tampil untuk anggota biasa');
  });

  it('uses the new default prefix "d" out of the box', async () => {
    const { handlePrefixCommand } = require('../src/commands/prefix');
    const { getGuildSettings } = require('../src/utils/storage');
    assert.strictEqual(getGuildSettings('guild1').prefix, 'd');
    const deps = makeDeps();
    await handlePrefixCommand(makeMessage('d boss status'), null, deps);
    assert.strictEqual(deps.calls.length, 1, 'prefix bawaan d harus dikenali');
  });

  it('lets a guild override the default prefix, and the old one stops working', async () => {
    const { handlePrefixCommand } = require('../src/commands/prefix');
    const { getGuildSettings } = require('../src/utils/storage');
    const deps = makeDeps();
    await handlePrefixCommand(makeMessage('d prefix dragneel', 'guild1', 'user1', true), null, deps);
    assert.strictEqual(getGuildSettings('guild1').prefix, 'dragneel');

    const after = makeDeps();
    await handlePrefixCommand(makeMessage('dragneel boss status', 'guild1', 'user1'), null, after);
    assert.strictEqual(after.calls.length, 1, 'prefix baru harus dikenali');

    const old = makeDeps();
    await handlePrefixCommand(makeMessage('d boss status', 'guild1', 'user1'), null, old);
    assert.strictEqual(old.calls.length, 0, 'prefix lama tidak boleh lagi memicu perintah');
  });
});

describe('vcstatus lewat prefix', () => {
  function voiceMessage(content, { admin = true, channel = { id: '111111111111111111', name: 'Mabar', type: 2 } } = {}) {
    const calls = [];
    const sent = [];
    return {
      calls,
      sent,
      guildId: 'guild1',
      author: { id: 'user1', bot: false },
      content,
      member: { permissions: { has: () => admin }, voice: { channel } },
      guild: { channels: { cache: new Map([[channel.id, channel]]), fetch: async () => channel }, roles: { fetch: async () => ({}) } },
      client: { rest: { put: async (route, options) => { calls.push({ route, options }); } } },
      reply: async payload => { sent.push(payload); },
    };
  }

  it('memasang status channel voice dari channel yang dimasuki', async () => {
    const { handlePrefixCommand } = require('../src/commands/prefix');
    const message = voiceMessage('d vcs Mabar jam 8');
    const calls = [];
    await handlePrefixCommand(message, null, { send: async (m, payload) => { calls.push(payload); } });

    assert.strictEqual(message.calls.length, 1);
    assert.strictEqual(message.calls[0].route, '/channels/111111111111111111/voice-status');
    assert.deepStrictEqual(message.calls[0].options, { body: { status: 'Mabar jam 8' } });
    assert.match(calls[0].content, /Status \*\*#Mabar\*\* diubah/);
  });

  it('menolak anggota tanpa izin Manage Channels', async () => {
    const { handlePrefixCommand } = require('../src/commands/prefix');
    const message = voiceMessage('d vcs Mabar', { admin: false });
    const calls = [];
    await handlePrefixCommand(message, null, { send: async (m, payload) => { calls.push(payload); } });

    assert.strictEqual(message.calls.length, 0);
    assert.match(calls[0].content, /Butuh izin/);
  });
});

describe('snipe lewat prefix', () => {
  function snipeMessage(content) {
    const sent = [];
    const embeds = [];
    const channel = {
      id: '444444444444444444',
      name: 'umum',
      isTextBased: () => true,
      permissionsFor: () => ({ has: () => true }),
      messages: {
        fetch: async () => new Map([['9', {
          id: '9', content: 'oi <@1>', createdTimestamp: 1700000000000, channelId: '444444444444444444',
          author: { id: '2' }, mentions: { users: new Map([['1', {}]]) },
        }]]),
      },
    };
    return {
      sent, embeds, channel,
      guildId: 'guild1',
      author: { id: '1', bot: false },
      content,
      member: { permissions: { has: () => true } },
      guild: { channels: { fetch: async () => channel }, roles: { fetch: async () => ({}) } },
      client: { user: { id: 'bot' }, users: { cache: new Map(), fetch: async () => null }, channels: { cache: new Map() } },
      reply: async payload => { sent.push(payload); },
    };
  }

  it('mengenali alias `tag` dan mengirim embed mention terakhir', async () => {
    const { handlePrefixCommand } = require('../src/commands/prefix');
    const message = snipeMessage('d tag');
    const calls = [];
    await handlePrefixCommand(message, null, {
      send: async (m, payload) => {
        calls.push(payload);
        if (payload.embeds) message.embeds.push(payload.embeds[0]);
      },
    });

    assert.strictEqual(calls.length, 1);
    assert.strictEqual(message.embeds.length, 1);
    assert.match(message.embeds[0].data.url, /\/444444444444444444\/9$/);
  });
});
