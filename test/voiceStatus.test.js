const { test, describe, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

let tempDir;
let vc;
let guard;
let storage;
const VOICE_ID = '111111111111111111';
const TEXT_ID = '222222222222222222';

function freshModules() {
  for (const key of Object.keys(require.cache)) {
    if (key.includes('voiceStatus') || key.includes('voice-status')) delete require.cache[key];
  }
  vc = require('../src/commands/voiceStatus');
  guard = require('../src/services/voiceStatusGuard');
  storage = require('../src/utils/voiceStatusStorage');
}

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'voice-status-'));
  process.chdir(tempDir);
  freshModules();
});

afterEach(() => {
  process.chdir(os.tmpdir());
  fs.rmSync(tempDir, { recursive: true, force: true });
});

const { ChannelType, PermissionFlagsBits, Routes } = require('discord.js');

function voiceChannel(id = VOICE_ID, name = 'Mabar') {
  return { id, name, type: ChannelType.GuildVoice };
}

function textChannel(id = TEXT_ID, name = 'umum') {
  return { id, name, type: ChannelType.GuildText };
}

function fakeRest() {
  const calls = [];
  return {
    calls,
    put: async (route, options) => { calls.push({ route, options }); },
  };
}

function fakeMember({ permissions = true, channel = voiceChannel() } = {}) {
  return {
    permissions: { has: perm => permissions && perm === PermissionFlagsBits.ManageChannels },
    voice: { channel },
  };
}

function fakeMessage({ member = fakeMember(), rest = fakeRest() } = {}) {
  const channels = new Map([[VOICE_ID, voiceChannel()], [TEXT_ID, textChannel()]]);
  const sent = [];
  const message = {
    sent,
    rest,
    guildId: 'g1',
    author: { id: 'u1', bot: false },
    member,
    client: { rest },
    guild: { channels: { cache: channels, fetch: async id => channels.get(id) || null } },
    reply: payload => { sent.push(payload); return payload; },
  };
  message.send = payload => { sent.push(payload); return payload; };
  return message;
}

function packet(status, channelId = VOICE_ID, guildId = 'g1') {
  return { t: 'VOICE_CHANNEL_STATUS_UPDATE', d: { guild_id: guildId, id: channelId, status } };
}

describe('parseArgs', () => {
  test('memisahkan channel, mode, dan teks', () => {
    assert.deepEqual(vc.parseArgs(['Mabar', 'jam', '8']), { channelId: '', text: 'Mabar jam 8', mode: 'set' });
    assert.deepEqual(vc.parseArgs([`<#${VOICE_ID}>`, 'Mabar']), { channelId: VOICE_ID, text: 'Mabar', mode: 'set' });
    assert.deepEqual(vc.parseArgs([VOICE_ID, 'Mabar']), { channelId: VOICE_ID, text: 'Mabar', mode: 'set' });
    assert.deepEqual(vc.parseArgs(['kunci', 'Mabar']), { channelId: '', text: 'Mabar', mode: 'lock' });
    assert.deepEqual(vc.parseArgs(['lock', `<#${VOICE_ID}>`].reverse().concat('Mabar')), { channelId: VOICE_ID, text: 'Mabar', mode: 'lock' });
    assert.deepEqual(vc.parseArgs(['lepas']), { channelId: '', text: '', mode: 'unlock' });
    assert.deepEqual(vc.parseArgs(['hapus']), { channelId: '', text: '', mode: 'clear' });
    assert.deepEqual(vc.parseArgs(['kunci', 'hapus']), { channelId: '', text: 'hapus', mode: 'lock' });
  });

  test('validateText menolak teks kosong dan kepanjangan', () => {
    assert.match(vc.validateText(''), /tidak boleh kosong/);
    assert.match(vc.validateText('x'.repeat(vc.MAX_LENGTH + 1)), /maksimal 500/);
    assert.equal(vc.validateText('x'.repeat(vc.MAX_LENGTH)), '');
  });
});

describe('resolveChannel', () => {
  test('memakai channel yang dimasuki kalau tidak disebut', async () => {
    const channel = voiceChannel();
    const result = await vc.resolveChannel({ guild: null, member: fakeMember({ channel }), channelId: '' });
    assert.equal(result.channel, channel);
  });

  test('menolak channel teks dan member yang belum masuk voice', async () => {
    const message = fakeMessage();
    const textResult = await vc.resolveChannel({ guild: message.guild, member: fakeMember(), channelId: TEXT_ID });
    assert.match(textResult.error, /bukan channel voice/);

    const missing = await vc.resolveChannel({ guild: message.guild, member: fakeMember({ channel: null }), channelId: '' });
    assert.match(missing.error, /belum masuk channel voice/);

    const unknown = await vc.resolveChannel({ guild: message.guild, member: fakeMember(), channelId: '999999999999999999' });
    assert.match(unknown.error, /tidak ditemukan/);
  });
});

describe('currentVoiceChannel', () => {
  test('mengutamakan voice state terbaru dari REST, bukan cache yang basi', async () => {
    const stale = voiceChannel('555555555555555555', 'Pois Lama');
    const fresh = voiceChannel(VOICE_ID, 'Pois Baru');
    const guild = { voiceStates: { fetch: async () => ({ channel: fresh }) } };
    const channel = await vc.currentVoiceChannel({ guild, member: fakeMember({ channel: stale }), userId: 'u1' });
    assert.equal(channel.id, VOICE_ID);
  });

  test('kembali ke cache kalau pengambilan state gagal', async () => {
    const stale = voiceChannel('555555555555555555', 'Pois Lama');
    const guild = { voiceStates: { fetch: async () => { throw new Error('rate limit'); } } };
    const channel = await vc.currentVoiceChannel({ guild, member: fakeMember({ channel: stale }), userId: 'u1' });
    assert.equal(channel.id, stale.id);
  });
});

describe('perintah vcstatus', () => {
  test('memasang status sekali tanpa mengunci', async () => {
    const message = fakeMessage();
    await vc.handleVoiceStatusCommand(message, ['Mabar', 'jam', '8'], 'd', { send: message.send });

    assert.equal(message.rest.calls.length, 1);
    assert.equal(message.rest.calls[0].route, Routes.channelVoiceStatus(VOICE_ID));
    assert.deepEqual(message.rest.calls[0].options, { body: { status: 'Mabar jam 8' } });
    assert.equal(storage.getLock('g1', VOICE_ID), null);
    assert.match(message.sent[0].content, /Status \*\*#Mabar\*\* diubah/);
  });

  test('mode kunci menyimpan teks ke penyimpanan', async () => {
    const message = fakeMessage();
    await vc.handleVoiceStatusCommand(message, ['kunci', 'Mabar', 'jam', '8'], 'd', { send: message.send });

    assert.deepEqual(message.rest.calls[0].options, { body: { status: 'Mabar jam 8' } });
    assert.equal(storage.getLock('g1', VOICE_ID).text, 'Mabar jam 8');
    assert.match(message.sent[0].content, /dikunci/);
  });

  test('mengubah teks pada channel terkunci ikut memperbarui kunci', async () => {
    const message = fakeMessage();
    await vc.handleVoiceStatusCommand(message, ['kunci', 'Mabar', 'jam', '8'], 'd', { send: message.send });
    await vc.handleVoiceStatusCommand(message, ['Mabar', 'jam', '9'], 'd', { send: message.send });

    assert.equal(storage.getLock('g1', VOICE_ID).text, 'Mabar jam 9');
    assert.deepEqual(message.rest.calls[1].options, { body: { status: 'Mabar jam 9' } });
    assert.match(message.sent[1].content, /Kunci diperbarui/);
  });

  test('lepas menghapus kunci tanpa mengubah status', async () => {
    const message = fakeMessage();
    await vc.handleVoiceStatusCommand(message, ['kunci', 'Mabar'], 'd', { send: message.send });
    await vc.handleVoiceStatusCommand(message, ['lepas'], 'd', { send: message.send });

    assert.equal(storage.getLock('g1', VOICE_ID), null);
    assert.equal(message.rest.calls.length, 1);
    assert.match(message.sent[1].content, /dilepas/);
  });

  test('hapus mengosongkan status dan melepas kunci', async () => {
    const message = fakeMessage();
    await vc.handleVoiceStatusCommand(message, ['kunci', 'Mabar'], 'd', { send: message.send });
    await vc.handleVoiceStatusCommand(message, ['hapus'], 'd', { send: message.send });

    assert.equal(storage.getLock('g1', VOICE_ID), null);
    assert.deepEqual(message.rest.calls[1].options, { body: { status: null } });
    assert.match(message.sent[1].content, /dihapus/);
  });

  test('mengedit channel yang baru dimasuki, bukan channel lama di cache', async () => {
    const stale = voiceChannel('555555555555555555', 'Pois Lama');
    const fresh = voiceChannel(VOICE_ID, 'Pois Baru');
    const rest = fakeRest();
    const message = fakeMessage({ rest, member: fakeMember({ channel: stale }) });
    message.guild.voiceStates = { fetch: async () => ({ channel: fresh }) };
    message.guild.channels.cache.set(fresh.id, fresh);

    await vc.handleVoiceStatusCommand(message, ['Mabar'], 'd', { send: message.send });

    assert.equal(rest.calls.length, 1);
    assert.equal(rest.calls[0].route, Routes.channelVoiceStatus(VOICE_ID));
    assert.match(message.sent[0].content, /#Pois Baru/);
  });

  test('menolak tanpa izin tanpa memanggil API', async () => {
    const message = fakeMessage({ member: fakeMember({ permissions: false }) });
    await vc.handleVoiceStatusCommand(message, ['Mabar'], 'd', { send: message.send });
    assert.equal(message.rest.calls.length, 0);
    assert.match(message.sent[0].content, /Butuh izin \*\*Manage Channels\*\*/);
  });

  test('melaporkan kegagalan API dan mengembalikan kunci lama', async () => {
    const message = fakeMessage();
    await vc.handleVoiceStatusCommand(message, ['kunci', 'Mabar'], 'd', { send: message.send });
    message.rest.put = async () => { throw Object.assign(new Error('Missing Permissions'), { code: 50013 }); };
    await vc.handleVoiceStatusCommand(message, ['Mabar', 'baru'], 'd', { send: message.send });

    assert.equal(storage.getLock('g1', VOICE_ID).text, 'Mabar');
    assert.match(message.sent[1].content, /izin \*\*Manage Channels\*\*/);
  });
});

describe('perintah slash', () => {
  test('mode kunci mengirim status ephemeral', async () => {
    const rest = fakeRest();
    const replies = [];
    const channel = voiceChannel();
    const interaction = {
      guildId: 'g1',
      member: fakeMember(),
      client: { rest },
      options: {
        getString: name => ({ mode: 'lock', teks: 'Mabar jam 8' }[name] ?? null),
        getChannel: () => channel,
      },
      reply: payload => { replies.push(payload); return payload; },
    };
    await vc.execute(interaction);
    assert.deepEqual(rest.calls[0].options, { body: { status: 'Mabar jam 8' } });
    assert.equal(storage.getLock('g1', channel.id).text, 'Mabar jam 8');
    assert.match(replies[0].content, /dikunci/);
  });

  test('menolak teks kosong pada mode pasang', async () => {
    const rest = fakeRest();
    const replies = [];
    const interaction = {
      guildId: 'g1',
      member: fakeMember(),
      client: { rest },
      options: { getString: () => null, getChannel: () => null },
      reply: payload => { replies.push(payload); return payload; },
    };
    await vc.execute(interaction);
    assert.equal(rest.calls.length, 0);
    assert.match(replies[0].content, /tidak boleh kosong/);
  });
});

describe('penjaga status terkunci', () => {
  test('memasang ulang saat bot lain mengubah status', async () => {
    const rest = fakeRest();
    const client = { rest };
    storage.setLock('g1', VOICE_ID, 'Mabar jam 8');

    const result = await guard.handlePacket(client, packet('🎵 Lagu Jockie'));
    assert.equal(result.restored, true);
    assert.deepEqual(rest.calls[0].options, { body: { status: 'Mabar jam 8' } });
  });

  test('memasang ulang saat bot lain menghapus status', async () => {
    const rest = fakeRest();
    storage.setLock('g1', VOICE_ID, 'Mabar jam 8');
    await guard.handlePacket({ rest }, packet(null));
    assert.deepEqual(rest.calls[0].options, { body: { status: 'Mabar jam 8' } });
  });

  test('mengabaikan perubahan yang berasal dari kita sendiri', async () => {
    const rest = fakeRest();
    storage.setLock('g1', VOICE_ID, 'Mabar jam 8');
    const result = await guard.handlePacket({ rest }, packet('Mabar jam 8'));
    assert.equal(result, null);
    assert.equal(rest.calls.length, 0);
  });

  test('mengabaikan channel yang tidak dikunci dan event lain', async () => {
    const rest = fakeRest();
    assert.equal(await guard.handlePacket({ rest }, packet('bebas')), null);
    assert.equal(await guard.handlePacket({ rest }, { t: 'MESSAGE_CREATE', d: {} }), null);
    assert.equal(rest.calls.length, 0);
  });

  test('perubahan balik dari bot lain tetap kena jeda walau tulisan kita cocok', async t => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    const rest = fakeRest();
    const client = { rest };
    storage.setLock('g1', VOICE_ID, 'Mabar jam 8');

    await guard.handlePacket(client, packet('lagu 1'));
    // Paket dari tulisan kita sendiri: teks sama dengan kunci, tidak ada aksi.
    assert.equal(await guard.handlePacket(client, packet('Mabar jam 8')), null);
    const again = await guard.handlePacket(client, packet('lagu 2'));
    assert.deepEqual(again, { scheduled: true });
    assert.equal(rest.calls.length, 1);
  });

  test('membatasi jeda minimum antar pemasangan ulang', async t => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    const rest = fakeRest();
    const client = { rest };
    storage.setLock('g1', VOICE_ID, 'Mabar jam 8');

    const first = await guard.handlePacket(client, packet('lagu 1'));
    assert.equal(first.restored, true);
    const second = await guard.handlePacket(client, packet('lagu 2'));
    assert.deepEqual(second, { scheduled: true });
    assert.equal(rest.calls.length, 1);

    t.mock.timers.tick(guard.MIN_INTERVAL_MS);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(rest.calls.length, 2);
  });

  test('berhenti menjaga kalau bentrok terus-menerus', async t => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    const rest = fakeRest();
    const client = { rest };
    storage.setLock('g1', VOICE_ID, 'Mabar jam 8');

    for (let i = 0; i < guard.WAR_LIMIT; i++) {
      await guard.handlePacket(client, packet(`lagu ${i}`));
      t.mock.timers.tick(guard.MIN_INTERVAL_MS);
    }
    const after = await guard.handlePacket(client, packet('lagu lain'));
    assert.deepEqual(after, { skipped: 'disabled' });
    assert.equal(rest.calls.length, guard.WAR_LIMIT);
  });

  test('restoreAll memasang semua kunci saat bot start', async () => {
    const rest = fakeRest();
    storage.setLock('g1', VOICE_ID, 'Mabar jam 8');
    storage.setLock('g1', '333333333333333333', 'Belajar');
    const count = await guard.restoreAll({ rest });
    assert.equal(count, 2);
    assert.equal(rest.calls.length, 2);
  });
});
