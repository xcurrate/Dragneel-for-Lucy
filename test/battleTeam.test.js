const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
let dir;
let store;
let command;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lucy-team-'));
  process.chdir(dir);
  delete require.cache[require.resolve('../src/utils/battleTeamStorage')];
  delete require.cache[require.resolve('../src/commands/battleTeam')];
  store = require('../src/utils/battleTeamStorage');
  command = require('../src/commands/battleTeam');
});

afterEach(() => {
  process.chdir(ROOT);
  fs.rmSync(dir, { recursive: true, force: true });
});

function message(userId = 'u1') {
  return { author: { id: userId }, guildId: 'g', channelId: 'c' };
}
function sender(replies) {
  return async (m, embed) => { replies.push(embed); };
}

describe('battle team slot weapon', () => {
  it('mengganti pet tidak menghapus senjata yang sudah ada', async () => {
    const team = store.createTeam('u1', 'Test').team;
    store.setActiveTeam('u1', team.name);
    store.setSlot('u1', team.name, 1, { animalKey: 'snail', weaponId: 1, weaponQuality: 80, passives: [] });
    const replies = [];
    await command.handleTeamCommand(message(), ['add', '1', 'hp=10,att=5,pr=2,wp=3,mag=0,mr=1'], 'd', { sendEmbed: sender(replies) });
    const slot = store.getActiveTeam('u1').slots.find(s => s.slot === 1);
    assert.equal(slot.weaponId, 1);
    assert.equal(slot.weaponQuality, 80);
  });

  it('pasif Conservation sekarang punya mekanik dan terpasang', async () => {
    const team = store.createTeam('u2', 'Test').team;
    store.setActiveTeam('u2', team.name);
    store.setSlot('u2', team.name, 1, { animalKey: 'snail' });
    const replies = [];
    await command.handleTeamCommand(message('u2'), ['s', 'crune', 'conservation'], 'd', { sendEmbed: sender(replies) });
    const slot = store.getActiveTeam('u2').slots.find(s => s.slot === 1);
    assert.ok(slot.weaponId);
    assert.ok(slot.passives.includes(30));
    assert.match(JSON.stringify(replies), /Conservation/);
    assert.doesNotMatch(JSON.stringify(replies), /belum punya mekanik simulasi/);
  });
});
