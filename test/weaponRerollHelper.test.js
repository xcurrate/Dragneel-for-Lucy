const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const helper = require('../src/services/weaponRerollHelper');

function cardMessage({ newQuality = 71 } = {}) {
  const current = '<:mrstaff:1> **[CURRENT]** Resurrection Staff | **ID:** `3Z7R` | **Kualitas:** <:mythic:2> 91% | **Kerusakan:** `WORN` | **Biaya WP:** 312 <:wp:3> | **Deskripsi:** Hidupkan kembali sekutu yang mati dan sembuhkan sebesar **86.1%** dari <:mg:4>MAG kamu\n<:lmanatap:5> **Mana Tap** - Semua damage yang kamu berikan memulihkan WP sebesar **29.25%** dari damage!\n<:llifesteal:6> **Lifesteal** - Semua damage yang kamu berikan menyembuhkanmu sebesar **34%** dari damage!';
  const next = `<:erstaff:7> **[NEW]** Resurrection Staff | **ID:** \`3Z7R\` | **Kualitas:** <:epic:8> ${newQuality}% | **Kerusakan:** \`WORN\` | **Biaya WP:** 312 <:wp:3> | **Deskripsi:** Hidupkan kembali sekutu yang mati dan sembuhkan sebesar **86.1%** dari <:mg:4>MAG kamu\n<:mhp:9> **Health Point** - Meningkatkan HP kamu sebesar **19.1%**\n<:csnail:10> **Snail** - Setiap kali kamu menyerang hewan, siput akan menampar musuh sebesar **6.7%** dari damage.`;
  return {
    id: 'card1', guildId: 'g', channelId: 'c',
    author: { id: helper.LUCY_BOT_ID },
    components: [{ type: 17, components: [
      { type: 10, content: '## pa menghabiskan 200 Weapon Shards untuk reroll!' },
      { type: 10, content: current },
      { type: 10, content: next },
      { type: 10, content: '-# Reroll Changes: 1 | Reroll Attempts: 1' },
      { type: 1, components: [{ type: 2, custom_id: 'rr_reroll' }] },
    ] }],
  };
}

beforeEach(() => helper.panels.clear());

describe('weapon reroll helper', () => {
  it('parseRerollCard membaca current vs new', () => {
    const card = helper.parseRerollCard(cardMessage());
    assert.equal(card.shards, 200);
    assert.equal(card.current.quality, 91);
    assert.equal(card.new.quality, 71);
    assert.equal(card.current.id, '3Z7R');
    assert.equal(card.current.passives[0].name, 'Mana Tap');
    assert.equal(card.current.passives[0].value, 29.25);
    assert.equal(card.new.passives[1].name, 'Snail');
    assert.equal(card.new.passives[1].value, 6.7);
  });

  it('percentile dan delta emoji', () => {
    assert.equal(Math.round(helper.passivePercentile('Mana Tap', 29.25)), 95);
    assert.equal(Math.round(helper.passivePercentile('Snail', 6.7)), 17);
    assert.equal(helper.deltaEmoji(71, 91), helper.DOWN);
    assert.equal(helper.deltaEmoji(95, 71), helper.UP);
    assert.equal(helper.deltaEmoji(80, 80), helper.EQUAL);
  });

  it('panel berisi quality current → new', () => {
    const embed = helper.buildPanelEmbed(helper.parseRerollCard(cardMessage()));
    const data = embed.data;
    assert.match(data.title, /Resurrection Staff/);
    const breakdown = data.fields.find(f => f.name.startsWith('**Current:**')).value;
    assert.match(breakdown, /\*\*312\*\* \(400-300: .*88%\)/);
    assert.match(breakdown, /\*\*86\.1\*\* \(60-90: .*87%\)/);
    assert.match(breakdown, /29\.25/);
    const newPassive = data.fields.find(f => f.name.startsWith('**New:**')).value;
    assert.match(newPassive, /6\.7/);
    assert.match(newPassive, /\(5-15: .*17%\)/);
    const passivePart = newPassive.split('⋯⋯⋯⋯⋯⋯⋯⋯⋯⋯⋯⋯⋯').pop();
    assert.ok(passivePart.split('\n').filter(line => line.includes('**')).every(line => line.includes(helper.DOWN)), 'delta per pasif');
  });

  it('reaction 📊 membuat panel lalu update saat kartu diedit', async () => {
    const sent = [];
    const edits = [];
    const panel = { id: 'panel1', edit: async payload => { edits.push(payload); } };
    const message = cardMessage();
    message.reply = async payload => { sent.push(payload); return panel; };
    message.channel = { messages: { fetch: async id => (id === 'panel1' ? panel : null) } };
    assert.equal(await helper.handleReaction({ emoji: { name: '📊' }, message }, { bot: false }), true);
    assert.equal(sent.length, 1);
    assert.ok(helper.panels.get('g:c:card1'));
    const updated = cardMessage({ newQuality: 95 });
    updated.channel = message.channel;
    assert.equal(await helper.handleUpdate(updated), true);
    assert.equal(edits.length, 1);
    assert.ok(edits[0].embeds[0].data.fields.find(f => f.name.startsWith('**New:**')));
  });
});

describe('weapon reroll helper — komponen discord.js', () => {
  it('mendeteksi kartu dari komponen class (data tanpa components)', () => {
    const classLike = component => {
      const { components = [], ...data } = component;
      return { data, components: components.map(classLike) };
    };
    const comps = cardMessage().components.map(classLike);
    assert.equal(helper.isRerollCard({ author: { id: helper.LUCY_BOT_ID }, components: comps }), true);
  });
});

describe('weapon reroll helper — format newline Lucy', () => {
  const CURRENT = `<:mrstaff:1> **[CURRENT]** Resurrection Staff
**ID:** \`3Z7R\`
**Kualitas:** <:mythic:2> 91%
**Kerusakan:** \`WORN\`
**Biaya WP:** 312 <:wp:3>
**Deskripsi:** Hidupkan kembali sekutu yang mati dan sembuhkan sebesar **86.1%** dari <:mg:4>MAG kamu

<:lmanatap:5> **Mana Tap** - Semua damage yang kamu berikan memulihkan WP sebesar **29.25%** dari damage!
<:llifesteal:6> **Lifesteal** - Semua damage yang kamu berikan menyembuhkanmu sebesar **34%** dari damage!`;
  const NEW = `<:rrstaff:7> **[NEW]** Resurrection Staff
**ID:** \`3Z7R\`
**Kualitas:** <:rare:8> 60%
**Kerusakan:** \`WORN\`
**Biaya WP:** 312 <:wp:3>
**Deskripsi:** Hidupkan kembali sekutu yang mati dan sembuhkan sebesar **86.1%** dari <:mg:4>MAG kamu

<:uhgen:9> **Regeneration** - Sembuhkan **6.85%** dari <:hp:10>HP maksimalmu setelah setiap giliran
<:usafeguard:11> **Safeguard** - Meniadakan **25.6**% damage yang diberikan kepadamu dengan <:wp:3>WP`;
  function message() {
    return {
      id: 'card2', guildId: 'g', channelId: 'c',
      author: { id: helper.LUCY_BOT_ID },
      components: [{ type: 17, components: [
        { type: 10, content: '## pa menghabiskan 200 Weapon Shards untuk reroll!' },
        { type: 10, content: CURRENT },
        { type: 10, content: NEW },
        { type: 1, components: [{ type: 2, custom_id: 'rr_reroll' }] },
      ] }],
    };
  }
  it('membaca nama + Safeguard (**25.6**%) dan breakdown stat utama', () => {
    const card = helper.parseRerollCard(message());
    assert.equal(card.current.name, 'Resurrection Staff');
    assert.equal(card.new.passives.find(p => p.name === 'Safeguard').value, 25.6);
    const embed = helper.buildPanelEmbed(card);
    const breakdown = embed.data.fields.find(f => f.name.startsWith('**Current:**')).value;
    assert.match(breakdown, /\*\*86\.1\*\* \(60-90: .*87%\)/);
    assert.match(breakdown, /\*\*312\*\* \(400-300: .*88%\)/);
    const newPassive = embed.data.fields.find(f => f.name.startsWith('**New:**')).value;
    assert.match(newPassive, /\*\*25\.6\*\* \(20-40: .*28%\)/);
    assert.equal(embed.data.fields.find(f => f.name === 'Description'), undefined);
  });

  it('command lw rr ... s/p menentukan judul', () => {
    assert.deepEqual(helper.parseRerollCommand('lw rr 3Z7R s'), { id: '3Z7R', mode: 'stat' });
    assert.deepEqual(helper.parseRerollCommand('lw rr 3Z7R p'), { id: '3Z7R', mode: 'passive' });
    const card = helper.parseRerollCard(message());
    assert.match(helper.buildPanelEmbed(card, 'stat').data.title, /Stat reroll/);
    assert.match(helper.buildPanelEmbed(card, 'passive').data.title, /Passive reroll/);
  });

  it('resolveCardEmojis memakai token mirror', () => {
    const dexStore = require('../src/utils/animalDexStorage');
    const original = dexStore.getEmojiToken;
    dexStore.getEmojiToken = id => (String(id) === '11' ? '<:cconser_mirror:999>' : original.call(dexStore, id));
    try {
      const card = helper.parseRerollCard(message());
      helper.resolveCardEmojis(card);
      assert.equal(card.new.passives.find(p => p.name === 'Safeguard').emoji, '<:cconser_mirror:999>');
    } finally {
      dexStore.getEmojiToken = original;
    }
  });
});

describe('weapon reroll helper — stat reroll (format Lucy)', () => {
  const CURRENT = `### <:rbhstaff:1> **\`[CURRENT]\`** Briar-Heart Staff
**ID:** \`G9WZU0\`
**Quality:** <:rare:2> 45%
**Wear:** \`WORN\`
**Weapon Cost:** 190 <:wp:3>

**__Description__**
At the start of the turn, apply <:ttether:4> **Thorn Tether** to your allies for 2 turns.
> <:ttether:4> **__Thorn Tether__** - The owner absorbs -**36.5%** of the incoming damage dealt, but also intercepts -**22.4%** of healing and -**21.7%** replenishing from the target.
> -# - <:shield:5> **Defense Buff** - Cannot be applied if the animal already has a defense buff.

<:mwp:6> **__Weapon Point__** - Increases your WP by **27.6%**.`;
  const NEW = `### <:ebhstaff:7> **\`[NEW]\`** Briar-Heart Staff
**ID:** \`G9WZU0\`
**Quality:** <:epic:8> 62.4%
**Wear:** \`WORN\`
**Weapon Cost:** 168 <:wp:3>

**__Description__**
At the start of the turn, apply <:ttether:4> **Thorn Tether** to your allies for 2 turns.
> <:ttether:4> **__Thorn Tether__** - The owner absorbs -**40%** of the incoming damage dealt, but also intercepts -**23.6%** of healing and -**26.3%** replenishing from the target.
> -# - <:shield:5> **Defense Buff** - Cannot be applied if the animal already has a defense buff.

<:mwp:6> **__Weapon Point__** - Increases your WP by **26.2%**.`;
  function statMessage() {
    return {
      id: 'stat1', guildId: 'g', channelId: 'c',
      author: { id: helper.LUCY_BOT_ID },
      components: [{ type: 17, components: [
        { type: 10, content: '### pa spent 100 <:weaponshard:9> Weapon Shards to reroll!' },
        { type: 10, content: CURRENT },
        { type: 10, content: NEW },
        { type: 10, content: '-# Reroll Changes: 0 | Reroll Attempts: 4' },
        { type: 1, components: [
          { type: 2, custom_id: 'rr_confirm' },
          { type: 2, custom_id: 'rr_reroll' },
          { type: 2, custom_id: 'rr_count', emoji: { name: 'weaponshard', id: '9' } },
        ] },
      ] }],
    };
  }

  it('mendeteksi kartu stat reroll ww dan memisahkan buff vs passive', () => {
    assert.equal(helper.isRerollCard(statMessage()), true);
    const card = helper.parseRerollCard(statMessage());
    assert.equal(card.current.name, 'Briar-Heart Staff');
    assert.equal(card.current.quality, 45);
    assert.equal(card.new.quality, 62.4);
    assert.equal(card.shards, 100);
    assert.equal(card.shardEmoji, '<:weaponshard:9>');
    const thorn = card.current.entries.find(entry => entry.name === 'Thorn Tether');
    assert.deepEqual(thorn.values, [36.5, 22.4, 21.7]);
    assert.equal(card.current.entries.find(entry => entry.name === 'Weapon Point').value, 27.6);
    const weapon = require('../src/data/battleData').findWeapon('Briar-Heart Staff');
    const cls = helper.classifyEntries(card.current, weapon);
    assert.equal(cls.buffs[0].name, 'Thorn Tether');
    assert.equal(cls.passives[0].name, 'Weapon Point');
  });

  it('panel stat reroll menampilkan WP + buff multi-value + passive', () => {
    const embed = helper.buildPanelEmbed(helper.parseRerollCard(statMessage()));
    assert.match(embed.data.title, /Stat reroll/);
    const next = embed.data.fields.find(f => f.name.startsWith('**New:**')).value;
    assert.match(next, /\*\*168\*\* \(240-140: .*72%\)/);
    assert.match(next, /\*\*40\*\* \(25-50: .*60%\)/);
    assert.match(next, /\*\*23\.6\*\* \(20-30: .*36%\)/);
    assert.match(next, /\*\*26\.3\*\* \(20-30: .*63%\)/);
    assert.match(next, /\*\*26\.2\*\* \(10-30: .*81%\)/);
    assert.match(embed.data.description, /400 <:weaponshard:9>/);
  });

  it('tidak memproses kartu dari bot selain Lucy', () => {
    const message = statMessage();
    message.author = { id: '408785106942164992' };
    assert.equal(helper.isRerollCard(message), false);
  });
});

describe('weapon reroll helper — passive tanpa %', () => {
  it('Energize **32.6** dibaca 32.6, bukan ?%', () => {
    const block = helper.parseBlock(`<:ebhstaff:1> **[NEW]** Briar-Heart Staff
**ID:** \`34IP\`
**Kualitas:** <:epic:2> 70%
**Biaya WP:** 170 <:wp:3>
**Deskripsi:** Di awal giliran, berikan **Thorn Tether** kepada sekutumu selama 2 giliran.

<:ewgen:4> **Energize** - Pulihkan **32.6** <:wp:3>WP setelah setiap giliran
<:renrage:5> **Enrage** - Setiap 10% HP yang hilang memberikan damage +**3.62%**`);
    const energize = block.entries.find(entry => entry.name === 'Energize');
    const enrage = block.entries.find(entry => entry.name === 'Enrage');
    assert.equal(energize.value, 32.6);
    assert.equal(energize.percent, false);
    assert.equal(enrage.value, 3.62);
    assert.equal(enrage.percent, true);
    const lines = helper.passiveBreakdownLines([{ ...energize, ranges: [[20, 40]] }]);
    assert.match(lines, /\*\*32\.6\*\* \(20-40: .*63%\)/);
    assert.doesNotMatch(lines, /\?/);
  });
});

describe('weapon reroll helper — pasif multi-stat', () => {
  it('Sacrifice dengan 2 stat menghasilkan 2 baris', () => {
    const block = helper.parseBlock(`<:rsac:1> **[NEW]** Conduit Claw
**ID:** \`47P9\`
**Kualitas:** <:epic:2> 68%
**Biaya WP:** 125 <:wp:3>
**Deskripsi:** Di awal giliran.

<:rsac:4> **Sacrifice** - Saat hewan ini mati, sembuhkan rekan satu tim sebesar **34%** dari HP maksimalnya dan pulihkan **31.4%** dari WP maksimalnya.`);
    const sacrifice = block.entries.find(entry => entry.name === 'Sacrifice');
    assert.deepEqual(sacrifice.values, [34, 31.4]);
    const lines = helper.passiveBreakdownLines([{ ...sacrifice, ranges: [[25, 50], [15, 35]] }]);
    assert.equal(lines.split('\n').length, 2);
    assert.match(lines, /\*\*34\*\* \(25-50: .*36%\)/);
    assert.match(lines, /\*\*31\.4\*\* \(15-35: .*82%\)/);
  });
});

describe('weapon reroll helper — Living Hive 2 stat', () => {
  it('Living Hive (swarm) menghasilkan 2 baris (WP + damage Pest)', () => {
    const block = helper.parseBlock(`<:rlhive:1> **[NEW]** Conduit Claw
**ID:** \`47P9\`
**Kualitas:** <:epic:2> 68%
**Biaya WP:** 125 <:wp:3>
**Deskripsi:** Di awal giliran.

<:rlhive:4> **Living Hive** - Saat memberi damage, habiskan **4.52** WP untuk menempelkan Pest. Pest memberi damage **6.4%** dari MAG.`);
    const hive = block.entries.find(entry => entry.name === 'Living Hive');
    assert.deepEqual(hive.values, [4.52, 6.4]);
    const lines = helper.passiveBreakdownLines([{ ...hive, ranges: [[8, 2], [2, 8]] }]);
    assert.equal(lines.split('\n').length, 2);
    assert.match(lines, /\*\*4\.52\*\* \(8-2: .*58%\)/);
    assert.match(lines, /\*\*6\.4\*\* \(2-8: .*73%\)/);
  });
});

describe('weapon reroll helper — pasif bertingkat', () => {
  it('Sturdy tampil dengan nama tier, bukan persentil', () => {
    const block = helper.parseBlock(`<:rsturdy:1> **[NEW]** Armor of Retribution
**ID:** \`AR1\`
**Kualitas:** <:rare:2> 55%
**Kerusakan:** \`FINE\`
**Biaya WP:** 150 <:wp:3>
**Deskripsi:** Berikan **50%** dari <:pr:4> PR kamu kepada seluruh tim.

<:sturdy:5> **Sturdy** - Sekali per battle, serangan langsung fatal menyisakan **1%** dari HP maksimum.`);
    const sturdy = block.entries.find(entry => entry.name === 'Sturdy');
    assert.equal(sturdy.value, 1);
    assert.equal(helper.passivePercentile('Sturdy', 1), null, 'pasif bertingkat tidak punya persentil');
    assert.equal(helper.passiveRank('Sturdy', 1), 'Common');
    assert.equal(helper.passiveRank('Sturdy', 4), 'Rare');
    assert.equal(helper.passiveRank('Sturdy', 10), 'Fabled');
    const lines = helper.passiveBreakdownLines([{ ...sturdy, ranges: [] }]);
    assert.match(lines, /\*\*1\*\* \(Common\)/);
    assert.doesNotMatch(lines, /\?/);
    assert.match(helper.passiveLines([{ ...sturdy, ranges: [] }]), /\*\*Sturdy\*\* — \*\*1%\*\* \(Common\)/);
  });
});

describe('weapon reroll helper — senjata multi stat', () => {
  it('Armor of Retribution menampilkan PR, MR, dan persen damage yang dialihkan', () => {
    const block = helper.parseBlock('<:mrstaff:1> **[NEW]** Armor of Retribution | **ID:** `70BI` | '
      + '**Kualitas:** <:epic:2> 72% | **Kerusakan:** `WORN` | **Biaya WP:** 141 <:wp:3> | '
      + '**Deskripsi:** Meningkatkan PR dan MR sebesar **13.7%**. Pantulkan **25%** damage yang diterima. '
      + 'Mengalihkan **46%** damage sekutu ke pemakai.');
    const weapon = require('../src/data/battleData').findWeapon('armorretribution');
    const lines = helper.breakdownLines(block, weapon, null);
    assert.match(lines, /\*\*13\.7\*\* \(10-20: /, 'PR/MR memakai angka 13.7');
    assert.match(lines, /\*\*46\*\* \(25-50: /, 'persen alihkan memakai angka 46');
    assert.match(lines, /\*\*141\*\* \(250-150: /);
    assert.doesNotMatch(lines, /\(\?/);
  });
});
