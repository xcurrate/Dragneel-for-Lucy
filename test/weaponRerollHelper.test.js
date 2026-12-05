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
    const quality = data.fields.find(f => f.name === 'Quality').value;
    assert.match(quality, /91%/);
    assert.match(quality, /71%/);
    assert.match(quality, /<:/, 'rank emoji dipakai');
    assert.equal(data.fields.find(f => f.name === 'Weapon cost'), undefined);
    const breakdown = data.fields.find(f => f.name === 'Breakdown').value;
    assert.match(breakdown, /range 60–90/);
    assert.match(data.fields.find(f => f.name === 'Current passive').value, /Mana Tap/);
    const newPassive = data.fields.find(f => f.name === 'New passive').value;
    assert.match(newPassive, /Snail/);
    assert.match(newPassive, /range 5–15/);
    assert.ok(newPassive.split('\n').filter(line => line.includes('**')).every(line => line.includes(helper.DOWN)), 'delta per pasif');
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
    assert.match(edits[0].embeds[0].data.fields.find(f => f.name === 'Quality').value, /95%/);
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
    const breakdown = embed.data.fields.find(f => f.name === 'Breakdown').value;
    assert.match(breakdown, /MAG:\*\* 86\.1% \(range 60–90 → 87%\)/);
    assert.match(breakdown, /WP:\*\* 312 \(range 400–300 → 88%\)/);
    const newPassive = embed.data.fields.find(f => f.name === 'New passive').value;
    assert.match(newPassive, /Safeguard:\*\* 25\.6% \(range 20–40 → 28%\)/);
    assert.equal(embed.data.fields.find(f => f.name === 'Description'), undefined);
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
