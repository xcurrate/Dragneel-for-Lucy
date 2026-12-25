const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ChannelType, PermissionFlagsBits, Routes } = require('discord.js');
const vc = require('../src/commands/voiceStatus');

const VOICE_ID = '111111111111111111';
const TEXT_ID = '222222222222222222';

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

function fakeMessage({ member = fakeMember(), rest = fakeRest(), guild = null } = {}) {
  const channels = new Map([[VOICE_ID, voiceChannel()], [TEXT_ID, textChannel()]]);
  const sent = [];
  return {
    sent,
    rest,
    guildId: 'g1',
    author: { id: 'u1', bot: false },
    member,
    client: { rest },
    guild: guild || { channels: { cache: channels, fetch: async id => channels.get(id) || null } },
    reply: payload => { sent.push(payload); return payload; },
  };
}

const sender = message => payload => { message.sent.push(payload); return payload; };

test('parseArgs memisahkan channel dan teks', () => {
  assert.deepEqual(vc.parseArgs(['Mabar', 'jam', '8']), { channelId: '', text: 'Mabar jam 8', clear: false });
  assert.deepEqual(vc.parseArgs([`<#${VOICE_ID}>`, 'Mabar']), { channelId: VOICE_ID, text: 'Mabar', clear: false });
  assert.deepEqual(vc.parseArgs([VOICE_ID, 'Mabar']), { channelId: VOICE_ID, text: 'Mabar', clear: false });
  assert.deepEqual(vc.parseArgs(['hapus']), { channelId: '', text: '', clear: true });
  assert.deepEqual(vc.parseArgs([`<#${VOICE_ID}>`, 'hapus']), { channelId: VOICE_ID, text: '', clear: true });
});

test('validateText menolak teks kosong dan kepanjangan', () => {
  assert.match(vc.validateText(''), /tidak boleh kosong/);
  assert.match(vc.validateText('x'.repeat(vc.MAX_LENGTH + 1)), /maksimal 500/);
  assert.equal(vc.validateText('x'.repeat(vc.MAX_LENGTH)), '');
  assert.equal(vc.validateText('Mabar jam 8'), '');
});

test('resolveChannel memakai channel yang dimasuki kalau tidak disebut', async () => {
  const channel = voiceChannel();
  const result = await vc.resolveChannel({ guild: null, member: fakeMember({ channel }), channelId: '' });
  assert.equal(result.channel, channel);
});

test('resolveChannel menolak channel teks dan member yang belum masuk voice', async () => {
  const message = fakeMessage();
  const textResult = await vc.resolveChannel({ guild: message.guild, member: fakeMember(), channelId: TEXT_ID });
  assert.match(textResult.error, /bukan channel voice/);

  const missing = await vc.resolveChannel({ guild: message.guild, member: fakeMember({ channel: null }), channelId: '' });
  assert.match(missing.error, /belum masuk channel voice/);

  const unknown = await vc.resolveChannel({ guild: message.guild, member: fakeMember(), channelId: '999999999999999999' });
  assert.match(unknown.error, /tidak ditemukan/);
});

test('handleVoiceStatusCommand memasang status di channel yang dimasuki', async () => {
  const message = fakeMessage();
  await vc.handleVoiceStatusCommand(message, ['Mabar', 'jam', '8'], 'd', { send: sender(message) });

  assert.equal(message.rest.calls.length, 1);
  const [call] = message.rest.calls;
  assert.equal(call.route, Routes.channelVoiceStatus(VOICE_ID));
  assert.deepEqual(call.options, { body: { status: 'Mabar jam 8' } });
  assert.match(message.sent[0].content, /Status \*\*#Mabar\*\* diubah/);
  assert.match(message.sent[0].content, /Mabar jam 8/);
});

test('handleVoiceStatusCommand bisa memilih channel dan menghapus status', async () => {
  const message = fakeMessage();
  await vc.handleVoiceStatusCommand(message, [`<#${VOICE_ID}>`, 'hapus'], 'd', { send: sender(message) });
  assert.deepEqual(message.rest.calls[0].options, { body: { status: null } });
  assert.match(message.sent[0].content, /dihapus/);
});

test('handleVoiceStatusCommand menolak tanpa izin tanpa memanggil API', async () => {
  const message = fakeMessage({ member: fakeMember({ permissions: false }) });
  await vc.handleVoiceStatusCommand(message, ['Mabar'], 'd', { send: sender(message) });
  assert.equal(message.rest.calls.length, 0);
  assert.match(message.sent[0].content, /Butuh izin \*\*Manage Channels\*\*/);
});

test('handleVoiceStatusCommand melaporkan kegagalan API dengan pesan ramah', async () => {
  const message = fakeMessage();
  message.rest.put = async () => { throw Object.assign(new Error('Missing Permissions'), { code: 50013 }); };
  await vc.handleVoiceStatusCommand(message, ['Mabar'], 'd', { send: sender(message) });
  assert.match(message.sent[0].content, /izin \*\*Manage Channels\*\*/);
});

test('perintah slash mengirim status ephemeral', async () => {
  const rest = fakeRest();
  const replies = [];
  const channel = voiceChannel();
  const interaction = {
    guildId: 'g1',
    member: fakeMember(),
    client: { rest },
    options: {
      getString: name => (name === 'teks' ? 'Mabar jam 8' : null),
      getChannel: name => (name === 'channel' ? channel : null),
    },
    reply: payload => { replies.push(payload); return payload; },
  };
  await vc.execute(interaction);
  assert.deepEqual(rest.calls[0].options, { body: { status: 'Mabar jam 8' } });
  assert.match(replies[0].content, /Status \*\*#Mabar\*\* diubah/);
});

test('perintah slash menolak teks kosong', async () => {
  const rest = fakeRest();
  const replies = [];
  const interaction = {
    guildId: 'g1',
    member: fakeMember(),
    client: { rest },
    options: { getString: () => '   ', getChannel: () => null },
    reply: payload => { replies.push(payload); return payload; },
  };
  await vc.execute(interaction);
  assert.equal(rest.calls.length, 0);
  assert.match(replies[0].content, /tidak boleh kosong/);
});
