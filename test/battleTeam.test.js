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

describe('d tm auto', () => {
  function autoMessage(userId) {
    const replies = [];
    const message = {
      author: { id: userId }, guildId: 'g', channelId: 'c',
      reply: async payload => {
        const record = { payload, lastEdit: null, edits: 0 };
        record.edit = async edit => { record.lastEdit = edit; record.edits += 1; return record; };
        replies.push(record);
        return record;
      },
    };
    return { message, replies };
  }

  it('menjelaskan format bila kata vs tidak ada', async () => {
    const team = store.createTeam('u9', 'Auto').team;
    store.setActiveTeam('u9', team.name);
    const replies = [];
    await command.handleTeamCommand(message('u9'), ['auto', '1'], 'd', { sendEmbed: sender(replies) });
    assert.match(JSON.stringify(replies), /tm auto <slot> vs/);
  });

  it('menolak nomor di luar 1-3 dan menyebut slot yang terisi', async () => {
    const team = store.createTeam('u8', 'Auto').team;
    store.setActiveTeam('u8', team.name);
    store.setSlot('u8', team.name, 2, { animalKey: 'snail' });
    const replies = [];
    await command.handleTeamCommand(message('u8'), ['auto', '9', 'vs', '100', 'snail'], 'd', { sendEmbed: sender(replies) });
    const text = JSON.stringify(replies);
    assert.match(text, /Slot harus 1-3/);
    assert.match(text, /Slot terisi di \*\*Auto\*\*: 2/);
  });

  it('menolak slot yang masih kosong', async () => {
    const team = store.createTeam('u7', 'Auto').team;
    store.setActiveTeam('u7', team.name);
    store.setSlot('u7', team.name, 1, { animalKey: 'snail' });
    const replies = [];
    await command.handleTeamCommand(message('u7'), ['auto', '3', 'vs', '100', 'snail'], 'd', { sendEmbed: sender(replies) });
    assert.match(JSON.stringify(replies), /Slot 3 di tim \*\*Auto\*\* masih kosong/);
  });

  it('mengurutkan senjata + pasif terbaik lalu mengedit pesan progres', async () => {
    const team = store.createTeam('u6', 'Auto').team;
    store.setActiveTeam('u6', team.name);
    store.setSlot('u6', team.name, 1, { level: 90, custom: { hp: 8, att: 1, pr: 2, wp: 3, mag: 5, mr: 1 } });

    // Pencarian penuh butuh belasan detik; tiga senjata cukup untuk menguji alur.
    const data = require('../src/data/battleData');
    const allWeapons = data.weapons;
    data.weapons = () => allWeapons().slice(0, 3);
    try {
      const { message: msg, replies } = autoMessage('u6');
      await command.handleTeamCommand(msg, ['auto', '1', 'vs', '100', 'snail'], 'd');
      const record = replies.at(-1);
      assert.ok(record.lastEdit, 'hasil akhir dikirim lewat edit');
      const text = JSON.stringify(record.lastEdit);
      assert.match(text, /Auto team/);
      assert.match(text, /menang/);
      assert.match(text, /Pasang hasilnya/);
    } finally {
      data.weapons = allWeapons;
    }
  });
});
