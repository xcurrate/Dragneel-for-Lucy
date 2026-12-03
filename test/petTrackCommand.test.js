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
