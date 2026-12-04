const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

let tempDir;
let originalCwd;

beforeEach(() => {
  originalCwd = process.cwd();
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ptcmd-'));
  process.chdir(tempDir);
  for (const key of Object.keys(require.cache)) {
    if (key.includes('/src/')) delete require.cache[key];
  }
});

afterEach(() => {
  process.chdir(originalCwd);
  fs.rmSync(tempDir, { recursive: true, force: true });
});

function message() {
  return { author: { id: 'u1', username: 'Ani' }, member: { displayName: 'Ani' } };
}

describe('pettrack command: filter vs track', () => {
  it('dpt <rank> hanya memfilter, tidak menimpa track', async () => {
    const { handlePetTrackCommand } = require('../src/commands/petTrack');
    const storage = require('../src/utils/petTrackerStorage');
    storage.setConfig('u1', { enabled: true, ranks: ['rare'] });
    const sent = [];
    await handlePetTrackCommand(message(), ['L'], 'd', { send: (m, payload) => sent.push(payload) });
    assert.deepEqual(storage.getConfig('u1').ranks, ['rare']);
    assert.equal(sent.length, 1);
    assert.ok(sent[0].embeds);
  });

  it('dpt set menimpa, dpt add menambah, dpt remove menghapus', async () => {
    const { handlePetTrackCommand } = require('../src/commands/petTrack');
    const storage = require('../src/utils/petTrackerStorage');
    const send = () => {};
    await handlePetTrackCommand(message(), ['set', 'L'], 'd', { send });
    assert.deepEqual(storage.getConfig('u1').ranks, ['legendary']);
    await handlePetTrackCommand(message(), ['add', 'M'], 'd', { send });
    assert.deepEqual(storage.getConfig('u1').ranks, ['legendary', 'mythic']);
    await handlePetTrackCommand(message(), ['remove', 'L'], 'd', { send });
    assert.deepEqual(storage.getConfig('u1').ranks, ['mythic']);
  });

  it('dpt import mencatat pet dari link pesan Lucy dan idempotent', async () => {
    const { handlePetTrackCommand } = require('../src/commands/petTrack');
    const storage = require('../src/utils/petTrackerStorage');
    const tracker = require('../src/services/petTracker');
    const sourceMessage = {
      id: '987654321098765432', guildId: '111111111111111111', channelId: '222222222222222222',
      createdTimestamp: 1796356240983, author: { id: tracker.LUCY_BOT_ID, bot: true },
      content: '**🌱 | Ani**, hunt diperkuat oleh <a:fgem2:1> !\n** |** Kamu menemukan: <:dowan_ha:3>',
    };
    const channel = { messages: { fetch: async id => (id === sourceMessage.id ? sourceMessage : null) } };
    const commandMessage = { ...message(), client: { channels: { cache: new Map(), fetch: async () => channel } } };
    storage.setConfig('u1', { enabled: true, ranks: ['cpatreon'] });
    const sent = [];
    const send = (m, payload) => sent.push(payload);
    const link = 'https://discord.com/channels/111111111111111111/222222222222222222/987654321098765432';
    await handlePetTrackCommand(commandMessage, ['import', link], 'd', { send });
    await handlePetTrackCommand(commandMessage, ['import', link], 'd', { send });
    assert.match(sent[0].content, /1.*pet dicatat/);
    assert.match(sent[1].content, /0.*sudah ada/);
    assert.equal(storage.countFinds('u1', {}), 1);
  });
});

describe('pettrack command: link tampil langsung', () => {
  it('menampilkan URL, bukan label [link]', async () => {
    const { handlePetTrackCommand } = require('../src/commands/petTrack');
    const storage = require('../src/utils/petTrackerStorage');
    storage.setConfig('u1', { enabled: true, ranks: ['gem'] });
    storage.recordFinds({
      userId: 'u1', guildId: 'g', channelId: 'c', messageId: 'm1', foundAt: Date.now(), withGems: true,
      finds: [{ slot: 0, petKey: 'gspider', petName: 'Spider', emoji: '<a:gspider:1>', rank: 'gem', rankEmoji: '<a:gem:2>' }],
    });
    const sent = [];
    await handlePetTrackCommand(message(), [], 'd', { send: (m, payload) => sent.push(payload), rawSub: 'pt' });
    const description = sent[0].embeds[0].data.description;
    assert.match(description, /https:\/\/discord\.com\/channels\/g\/c\/m1/);
    assert.doesNotMatch(description, /\[link\]/);
  });
});

describe('pettrack points', () => {
  it('default, kustom, reset, dan total poin', () => {
    const storage = require('../src/utils/petTrackerStorage');
    assert.equal(storage.getPoints('u1').mythic, 10);
    storage.setPoints('u1', { mythic: 20 });
    assert.equal(storage.getPoints('u1').mythic, 20);
    storage.resetPoints('u1');
    assert.equal(storage.getPoints('u1').mythic, 10);
    storage.recordFinds({
      userId: 'u1', guildId: 'g', channelId: 'c', messageId: 'm1', foundAt: Date.now(), withGems: true,
      finds: [
        { rank: 'mythic', petName: 'M', emoji: '<:m:1>' },
        { rank: 'gem', petName: 'G', emoji: '<a:g:2>' },
      ],
    });
    assert.equal(storage.sumPoints('u1', {}), 60);
    assert.ok(storage.findByMessage('u1', 'm1'));
  });

  it('command points melihat dan mengubah poin', async () => {
    const { handlePetTrackCommand } = require('../src/commands/petTrack');
    const storage = require('../src/utils/petTrackerStorage');
    const sent = [];
    const send = (m, payload) => sent.push(payload);
    await handlePetTrackCommand(message(), ['points'], 'd', { send, rawSub: 'pt' });
    assert.match(sent[0].content, /mythic: \*\*10\*\*/);
    await handlePetTrackCommand(message(), ['points', 'M', '20'], 'd', { send, rawSub: 'pt' });
    assert.equal(storage.getPoints('u1').mythic, 20);
    await handlePetTrackCommand(message(), ['points', 'reset'], 'd', { send, rawSub: 'pt' });
    assert.equal(storage.getPoints('u1').mythic, 10);
  });

  it('panel menampilkan total poin', async () => {
    const { handlePetTrackCommand } = require('../src/commands/petTrack');
    const storage = require('../src/utils/petTrackerStorage');
    storage.recordFinds({
      userId: 'u1', guildId: 'g', channelId: 'c', messageId: 'm1', foundAt: Date.now(), withGems: true,
      finds: [
        { rank: 'mythic', petName: 'M', emoji: '<:m:1>' },
        { rank: 'gem', petName: 'G', emoji: '<a:g:2>' },
      ],
    });
    const sent = [];
    await handlePetTrackCommand(message(), [], 'd', { send: (m, payload) => sent.push(payload), rawSub: 'pt' });
    const settings = sent[0].embeds[0].data.fields.find(field => field.name === 'Settings').value;
    assert.match(settings, /Total poin:\*\* 60/);
  });
});

describe('pettrack ping mode', () => {
  it('default reply, bisa diubah dan tidak ter-reset', () => {
    const storage = require('../src/utils/petTrackerStorage');
    assert.equal(storage.getConfig('u1').pingMode, 'reply');
    storage.setConfig('u1', { enabled: true, ranks: ['gem'], pingMode: 'tag' });
    assert.equal(storage.getConfig('u1').pingMode, 'tag');
    storage.setConfig('u1', { enabled: true, ranks: ['gem'] });
    assert.equal(storage.getConfig('u1').pingMode, 'tag', 'pingMode dipertahankan');
  });

  it('notifyCatch reply tanpa ping, tag memakai mention', async () => {
    const pt = require('../src/services/petTracker');
    const storage = require('../src/utils/petTrackerStorage');
    const sent = [];
    const message = { guildId: 'g', reply: async payload => sent.push(payload) };
    const find = { rank: 'gem', petName: 'Spider', emoji: '<a:gspider:1>', rankEmoji: '<a:gem:2>' };
    storage.setConfig('u1', { enabled: true, ranks: ['gem'], pingMode: 'reply' });
    await pt.notifyCatch(message, { userId: 'u1', name: 'Ani' }, find);
    assert.equal(sent[0].content, '');
    assert.deepEqual(sent[0].allowedMentions, { parse: [] });
    storage.setConfig('u1', { enabled: true, ranks: ['gem'], pingMode: 'tag' });
    await pt.notifyCatch(message, { userId: 'u1', name: 'Ani' }, find);
    assert.equal(sent[1].content, '<@u1>');
    assert.deepEqual(sent[1].allowedMentions, { users: ['u1'] });
  });

  it('command ping mengubah mode', async () => {
    const { handlePetTrackCommand } = require('../src/commands/petTrack');
    const storage = require('../src/utils/petTrackerStorage');
    const send = () => {};
    await handlePetTrackCommand(message(), ['ping', 'tag'], 'd', { send, rawSub: 'pt' });
    assert.equal(storage.getConfig('u1').pingMode, 'tag');
    await handlePetTrackCommand(message(), ['ping', 'reply'], 'd', { send, rawSub: 'pt' });
    assert.equal(storage.getConfig('u1').pingMode, 'reply');
  });
});

describe('pettrack rescan', () => {
  it('fetchRecentMessages mengumpulkan dan mengurutkan pesan', async () => {
    const { fetchRecentMessages } = require('../src/commands/petTrack');
    const page = [{ id: 'm1', createdTimestamp: 2 }, { id: 'm2', createdTimestamp: 1 }];
    const channel = { messages: { fetch: async () => ({ size: 2, values: () => page }) } };
    const out = await fetchRecentMessages(channel, 10);
    assert.deepEqual(out.map(m => m.id), ['m2', 'm1']);
  });

  it('rescan mencatat finds dari pesan Lucy', async () => {
    const { handlePetTrackCommand } = require('../src/commands/petTrack');
    const petTracker = require('../src/services/petTracker');
    const storage = require('../src/utils/petTrackerStorage');
    const TARGET = '111111111111111111';
    storage.setConfig(TARGET, { enabled: true, ranks: ['gem'] });
    const lucyMsg = {
      id: 'lm1',
      createdTimestamp: Date.now(),
      author: { id: petTracker.LUCY_BOT_ID, bot: true },
      content: '**🌱 | Ani**, hunt diperkuat oleh <a:fgem2:1>`[1/10]` !\n**<:blank:2> |** Kamu menemukan: <a:gspider:3>',
    };
    const channel = {
      id: 'c', name: 'hunt', isTextBased: () => true,
      messages: { fetch: async () => ({ size: 1, values: () => [lucyMsg] }) },
    };
    const sent = [];
    const message = {
      guildId: 'g',
      author: { id: 'dev', username: 'dev' },
      member: { permissions: { has: () => true } },
      guild: { channels: { cache: { find: () => channel } } },
      client: { channels: { cache: new Map([['c', channel]]), fetch: async () => channel } },
    };
    await handlePetTrackCommand(message, ['rescan', '#hunt', TARGET], 'd', {
      send: (m, payload) => sent.push(payload), rawSub: 'pt', admin: true,
    });
    assert.equal(storage.countFinds(TARGET, {}), 1);
    assert.match(sent[0].content, /Rescan selesai/);
  });
});
