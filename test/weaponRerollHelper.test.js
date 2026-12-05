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
    assert.match(data.fields.find(f => f.name === 'Quality').value, /91% → 71%/);
    assert.match(data.fields.find(f => f.name === 'Current passive').value, /Mana Tap/);
    assert.match(data.fields.find(f => f.name === 'New passive').value, /Snail/);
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
  it('mendeteksi kartu dari customId pada komponen class', () => {
    const raw = cardMessage().components;
    const wrapped = raw.map(container => ({
      data: container,
      components: (container.components || []).map(child => ({
        data: child,
        components: (child.components || []).map(grand => ({
          data: grand,
          customId: grand.custom_id,
          components: (grand.components || []).map(leaf => ({ data: leaf, customId: leaf.custom_id })),
        })),
      })),
    }));
    assert.equal(helper.isRerollCard({ author: { id: helper.LUCY_BOT_ID }, components: wrapped }), true);
  });
});
