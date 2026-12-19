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

  // Pencarian penuh butuh belasan detik; tiga senjata cukup untuk menguji alur.
  function withFewWeapons(fn) {
    const data = require('../src/data/battleData');
    const allWeapons = data.weapons;
    data.weapons = () => allWeapons().slice(0, 3);
    return Promise.resolve().then(fn).finally(() => { data.weapons = allWeapons; });
  }

  it('menjelaskan format bila kata vs tidak ada', async () => {
    const team = store.createTeam('u9', 'Auto').team;
    store.setActiveTeam('u9', team.name);
    const replies = [];
    await command.handleTeamCommand(message('u9'), ['auto'], 'd', { sendEmbed: sender(replies) });
    assert.match(JSON.stringify(replies), /tm auto \[tim\] \[slot=<n>\] \[lvl<n>\|lvl<n>\/<m>\]/);
  });

  it('menolak tim yang tidak ada', async () => {
    const replies = [];
    await command.handleTeamCommand(message('u8'), ['auto', '9', 'vs', '100', 'snail'], 'd', { sendEmbed: sender(replies) });
    assert.match(JSON.stringify(replies), /Tim \*\*9\*\* tidak ditemukan/);
  });

  it('menolak tim yang belum punya hewan', async () => {
    const team = store.createTeam('u7', 'Kosong').team;
    store.setActiveTeam('u7', team.name);
    const replies = [];
    await command.handleTeamCommand(message('u7'), ['auto', 'vs', '100', 'snail'], 'd', { sendEmbed: sender(replies) });
    assert.match(JSON.stringify(replies), /belum punya hewan di slot mana pun/);
  });

  it('memakai tim aktif dan mengoptimasi semua slot terisi', async () => {
    const team = store.createTeam('u6', 'Auto').team;
    store.setActiveTeam('u6', team.name);
    store.setSlot('u6', team.name, 1, { level: 90, custom: { hp: 8, att: 1, pr: 2, wp: 3, mag: 5, mr: 1 } });
    store.setSlot('u6', team.name, 2, { level: 80, custom: { hp: 7, att: 2, pr: 3, wp: 2, mag: 4, mr: 2 } });

    await withFewWeapons(async () => {
      const { message: msg, replies } = autoMessage('u6');
      await command.handleTeamCommand(msg, ['auto', 'vs', '100', 'snail'], 'd');
      const record = replies.at(-1);
      assert.ok(record.lastEdit, 'hasil akhir dikirim lewat edit');
      const text = JSON.stringify(record.lastEdit);
      assert.match(text, /Slot 1 · stat manual/);
      assert.match(text, /Slot 2 · stat manual/);
      assert.match(text, /menang/);
      assert.match(text, /tm s <senjata> <pasif> 2/);
    });
  });

  it('membatasi pencarian ke slot tertentu dengan slot=1', async () => {
    const team = store.createTeam('u4', 'SatuSlot').team;
    store.setActiveTeam('u4', team.name);
    store.setSlot('u4', team.name, 1, { level: 90, custom: { hp: 8, att: 1, pr: 2, wp: 3, mag: 5, mr: 1 } });
    store.setSlot('u4', team.name, 2, { level: 80, custom: { hp: 7, att: 2, pr: 3, wp: 2, mag: 4, mr: 2 } });

    await withFewWeapons(async () => {
      const { message: msg, replies } = autoMessage('u4');
      await command.handleTeamCommand(msg, ['auto', 'slot=1', 'vs', '100', 'snail'], 'd');
      const text = JSON.stringify(replies.at(-1).lastEdit);
      assert.match(text, /_slot 1 · saring 8 run, finalis 60 run/);
      assert.match(text, /Slot 1 · stat manual/);
      assert.doesNotMatch(text, /Slot 2 · stat manual/);
    });
  });

  it('menolak slot= yang kosong atau di luar 1-3', async () => {
    const team = store.createTeam('u3', 'CekSlot').team;
    store.setActiveTeam('u3', team.name);
    store.setSlot('u3', team.name, 1, { level: 90, custom: { hp: 8, att: 1, pr: 2, wp: 3, mag: 5, mr: 1 } });

    const kosong = [];
    await command.handleTeamCommand(message('u3'), ['auto', 'slot=3', 'vs', '100', 'snail'], 'd', { sendEmbed: sender(kosong) });
    assert.match(JSON.stringify(kosong), /Slot 3 di tim \*\*CekSlot\*\* masih kosong/);

    const invalid = [];
    await command.handleTeamCommand(message('u3'), ['auto', 'slot=9', 'vs', '100', 'snail'], 'd', { sendEmbed: sender(invalid) });
    assert.match(JSON.stringify(invalid), /harus berisi nomor slot 1-3/);
  });

  it('slot= memakai seluruh tim, bukan satu pet saja', async () => {
    const team = store.createTeam('u2', 'Komposisi').team;
    store.setActiveTeam('u2', team.name);
    store.setSlot('u2', team.name, 1, { level: 90, custom: { hp: 8, att: 1, pr: 2, wp: 3, mag: 5, mr: 1 } });
    store.setSlot('u2', team.name, 2, { level: 80, custom: { hp: 9, att: 2, pr: 3, wp: 2, mag: 4, mr: 2 } });

    await withFewWeapons(async () => {
      const semua = autoMessage('u2');
      await command.handleTeamCommand(semua.message, ['auto', 'vs', '100', 'snail'], 'd');
      const satu = autoMessage('u2');
      await command.handleTeamCommand(satu.message, ['auto', 'slot=1', 'vs', '100', 'snail'], 'd');

      const slotOne = text => text.split('**Slot 1')[1].split('`d tm s')[0].trim();
      const semuaText = semua.replies.at(-1).lastEdit.embeds[0].data.description;
      const satuText = satu.replies.at(-1).lastEdit.embeds[0].data.description;
      assert.equal(slotOne(satuText), slotOne(semuaText), 'slot 1 sama walau hanya satu slot dicari');
      assert.doesNotMatch(satuText, /Slot 2 · stat manual/);
    });
  });

  it('menerima level=, quality=, dan runs=', async () => {
    const team = store.createTeam('u10', 'Opsi').team;
    store.setActiveTeam('u10', team.name);
    store.setSlot('u10', team.name, 1, { level: 90, custom: { hp: 8, att: 1, pr: 2, wp: 3, mag: 5, mr: 1 } });

    await withFewWeapons(async () => {
      const { message: msg, replies } = autoMessage('u10');
      await command.handleTeamCommand(msg, ['auto', 'level=60', 'quality=85', 'runs=20', 'vs', '100', 'snail'], 'd');
      const text = JSON.stringify(replies.at(-1).lastEdit);
      assert.match(text, /finalis 20 run/);
      assert.match(text, /senjata quality 85/);
      assert.match(text, /level kita 60/);
      assert.match(text, /Lv 60/);
    });
  });

  it('passives=1 melewati pasangan, default menguji pasangan dan tripel', async () => {
    const team = store.createTeam('u12', 'Pasif').team;
    store.setActiveTeam('u12', team.name);
    store.setSlot('u12', team.name, 1, { level: 90, custom: { hp: 8, att: 1, pr: 2, wp: 3, mag: 5, mr: 1 } });

    const data = require('../src/data/battleData');
    const allWeapons = data.weapons;
    data.weapons = () => allWeapons().filter(weapon => Number(weapon.passiveCount) >= 2);
    try {
      const count = async option => {
        const { message: msg, replies } = autoMessage('u12');
        const args = option ? ['auto', option, 'vs', '100', 'snail'] : ['auto', 'vs', '100', 'snail'];
        await command.handleTeamCommand(msg, args, 'd');
        const text = JSON.stringify(replies[0].payload);
        return Number(/Mulai menghitung (\d+) kombinasi/.exec(text)[1]);
      };
      const tunggal = await count('passives=1');
      const pasangan = await count('passives=2');
      const tripel = await count();
      assert.equal(tunggal, 0, 'Orb of Potency butuh minimal 2 pasif, jadi tidak ada kandidat tunggal');
      assert.equal(pasangan, (8 * 7) / 2, 'pasangan dari 8 pasif teratas');
      assert.equal(tripel - pasangan, (5 * 4 * 3) / 6, 'Orb of Potency mendapat kombinasi 3 pasif');
    } finally {
      data.weapons = allWeapons;
    }
  });

  it('tidak menyarankan jumlah pasif di bawah batas senjata', async () => {
    const team = store.createTeam('u14', 'Minimal').team;
    store.setActiveTeam('u14', team.name);
    store.setSlot('u14', team.name, 1, { level: 90, custom: { hp: 8, att: 1, pr: 2, wp: 3, mag: 5, mr: 1 } });

    const data = require('../src/data/battleData');
    const allWeapons = data.weapons;
    data.weapons = () => allWeapons().filter(weapon => weapon.name === 'Great Sword');
    try {
      const { message: msg, replies } = autoMessage('u14');
      await command.handleTeamCommand(msg, ['auto', 'vs', '100', 'snail'], 'd');
      const text = JSON.stringify(replies.at(-1).lastEdit);
      assert.doesNotMatch(text, /Great Sword\*\* tanpa pasif/, 'Great Sword wajib minimal 1 pasif');
      assert.match(text, /Great Sword/);
    } finally {
      data.weapons = allWeapons;
    }
  });

  it('menolak nilai passives= di luar 1-3', async () => {
    const team = store.createTeam('u13', 'PasifSalah').team;
    store.setActiveTeam('u13', team.name);
    store.setSlot('u13', team.name, 1, { level: 90, custom: { hp: 8, att: 1, pr: 2, wp: 3, mag: 5, mr: 1 } });
    const replies = [];
    await command.handleTeamCommand(message('u13'), ['auto', 'passives=4', 'vs', '100', 'snail'], 'd', { sendEmbed: sender(replies) });
    assert.match(JSON.stringify(replies), /passives=. harus angka 1-3/);
  });

  it('menerima flag lvl seperti d sim', async () => {
    const team = store.createTeam('u15', 'Lvl').team;
    store.setActiveTeam('u15', team.name);
    store.setSlot('u15', team.name, 1, { level: 90, custom: { hp: 8, att: 1, pr: 2, wp: 3, mag: 5, mr: 1 } });

    await withFewWeapons(async () => {
      const header = async args => {
        const { message: msg, replies } = autoMessage('u15');
        await command.handleTeamCommand(msg, args, 'd');
        return replies[0].payload.embeds[0].data.description.split('\n')[1];
      };
      assert.match(await header(['auto', 'lvl100/60', 'vs', '100', 'snail']), /level kita 100 · level lawan 60/);
      assert.match(await header(['auto', 'lvl/40', 'vs', '100', 'snail']), /level lawan 40/);
      assert.doesNotMatch(await header(['auto', 'lvl/40', 'vs', '100', 'snail']), /level kita/);
      assert.match(await header(['auto', '-lvl70', 'level=80', 'vs', '100', 'snail']), /level kita 80 · level lawan 70/);
    });

    const replies = [];
    await command.handleTeamCommand(message('u15'), ['auto', 'lvl', 'vs', '100', 'snail'], 'd', { sendEmbed: sender(replies) });
    assert.match(JSON.stringify(replies), /Format level salah/);
  });

  it('menampilkan seri dan kalah, bukan hanya persen menang', async () => {
    const team = store.createTeam('u16', 'Seri').team;
    store.setActiveTeam('u16', team.name);
    store.setSlot('u16', team.name, 1, {
      level: 100,
      custom: { hp: 100000, att: 1, pr: 100000, wp: 10, mag: 1, mr: 100000 },
    });

    await withFewWeapons(async () => {
      const { message: msg, replies } = autoMessage('u16');
      await command.handleTeamCommand(msg, ['auto', 'runs=10', 'vs', '100', 'snail', ',', '100', 'snail'], 'd');
      const text = JSON.stringify(replies.at(-1).lastEdit);
      // Tanpa senjata, tim ini tidak bisa membunuh lawan dalam 24 turn: seri, bukan kalah.
      assert.match(text, /Sekarang: tanpa senjata — 0% menang · 100% seri/);
    });
  });

  it('menolak opsi yang tidak relevan untuk auto', async () => {
    const team = store.createTeam('u11', 'Tolak').team;
    store.setActiveTeam('u11', team.name);
    store.setSlot('u11', team.name, 1, { level: 90, custom: { hp: 8, att: 1, pr: 2, wp: 3, mag: 5, mr: 1 } });

    const replies = [];
    await command.handleTeamCommand(message('u11'), ['auto', 'weapon=crune', 'vs', '100', 'snail'], 'd', { sendEmbed: sender(replies) });
    assert.match(JSON.stringify(replies), /Opsi `weapon=` tidak dipakai/);

    const badRuns = [];
    await command.handleTeamCommand(message('u11'), ['auto', 'runs=3', 'vs', '100', 'snail'], 'd', { sendEmbed: sender(badRuns) });
    assert.match(JSON.stringify(badRuns), /runs=. harus angka 10-500/);
  });

  it('menerima ID tim sebagai argumen', async () => {
    const team = store.createTeam('u5', 'LewatId').team;
    store.setActiveTeam('u5', 'Tim Lain');
    store.createTeam('u5', 'Tim Lain');
    store.setActiveTeam('u5', 'Tim Lain');
    store.setSlot('u5', 'LewatId', 1, { level: 90, custom: { hp: 8, att: 1, pr: 2, wp: 3, mag: 5, mr: 1 } });

    await withFewWeapons(async () => {
      const { message: msg, replies } = autoMessage('u5');
      await command.handleTeamCommand(msg, ['auto', String(team.slotId), 'vs', '100', 'snail'], 'd');
      const text = JSON.stringify(replies.at(-1).lastEdit);
      assert.match(text, /LewatId/);
    });
  });
});
