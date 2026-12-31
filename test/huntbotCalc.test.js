const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const calc = require('../src/services/huntbotCalc');

function text(content) {
  return { type: 10, content };
}

function sampleMessage(overrides = {}) {
  return {
    id: '1575468906720657499',
    channelId: '1563479019624857710',
    guildId: '1554454222416646145',
    author: { id: '1438615298012872817', bot: true },
    components: [{
      type: 17,
      components: [
        text('## nnneozen - HuntBot\n-# Berburu'),
        text('### HUNTBOT sedang berburu!\n> `[■■■■]` **97.02%**'),
        text('### Trait HuntBot'),
        text('> **Tema Satu**\n> `Lvl 215 [MAX]`\n\n> **Tema Dua**\n> `Lvl 124 [3017/36706]`'),
        text('> **Tema Tiga**\n> `Lvl 5 [MAX]`\n\n> **Tema Empat**\n> `Lvl 200 [MAX]`'),
        text('> **Tema Lima**\n> `Lvl 200 [MAX]`\n\n> **Tema Enam**\n> `Lvl 86 [755626/3529946]`'),
        text('Essence Hewan — `492,463`\n-# `Max Autohunt saat ini: 3,096 hewan, 64,500 essence, dan 90,300 xp untuk 15,480 lucent`'),
        text('Gain - `5000 essence/H`'),
      ],
    }],
    ...overrides,
  };
}

// Kartu HuntBot setelah revamp UI: status di header, progress bar `62.4%`,
// essence + `Sekali berburu maksimal`, lalu trait `**<emoji> Nama - `nilai`** ·
// Lv. 215` dengan progress di baris berikutnya (`MAX` atau `a/b`).
function revampMessage(overrides = {}) {
  const trait = (emoji, name, value, level, progress) => text(
    `**<:${emoji}:1> ${name} - \`${value}\`** · Lv. ${level}\n\`[■■■■□□□□□□]\` \`${progress}\``,
  );
  return {
    id: '1588141604026458124',
    channelId: '1584836735920115786',
    guildId: '1584836734435196971',
    author: { id: '1438615298012872817', bot: true },
    components: [{
      type: 17,
      components: [
        text('## <:rbot:2> nnneozen - HuntBot\n⏳ Berburu · Kembali dalam **4H 51M**\n-# 🏆 Peringkat #11 · @nnneozen'),
        text('`[■■■■■■■■■■□□□□□□]` **62.4%**\n🐾 **1,932** hewan'),
        text('### <a:essence:3> Essence Hewan · `2,063,169`\n**Sekali berburu maksimal** · `15,480 lucent`\n-# 3,096 hewan · 64,500 essence · 90,300 XP'),
        text('### 📊 Trait HuntBot\n-# Gunakan tombol **Upgrade** atau `lucy upgrade <trait> <count>`'),
        trait('efficiency', 'Efficiency', '240/H', 215, 'MAX'),
        trait('duration', 'Duration', '12.9H', 124, '3017/36706'),
        trait('lucent', 'Cost', '5 lucent', 5, 'MAX'),
        trait('gain', 'Gain', '5000 essence/H', 200, 'MAX'),
        trait('experience', 'Experience', '7000 xp/H', 200, 'MAX'),
        trait('radar', 'Radar', '0.00048 %', 119, '2716890/7887204'),
      ],
    }],
    ...overrides,
  };
}

describe('huntbot calculation formula', () => {
  it('matches the validated MAX ALL and per-trait values', () => {
    assert.equal(calc.MAX_ALL, 451002857406);
    assert.equal(calc.cumulativeXp(100, calc.TRAITS.find(t => t.key === 'radar')), 145367518);
    const efficiency = calc.TRAITS.find(t => t.key === 'efficiency');
    assert.equal(calc.cumulativeXp(200, efficiency) - calc.cumulativeXp(100, efficiency), 6556464);
  });
});

describe('huntbot message parsing', () => {
  it('reads six ordered Lvl fields even when labels are themed', () => {
    const parsed = calc.parseHuntBotMessage(sampleMessage());
    assert.ok(parsed);
    assert.deepEqual(parsed.traits.map(t => t.level), [215, 124, 5, 200, 200, 86]);
    assert.deepEqual(parsed.traits.map(t => t.currentXp), [0, 3017, 0, 0, 0, 755626]);
    assert.equal(parsed.ownedEssence, 492463);
    assert.deepEqual(parsed.autohunt, { animals: 3096, essence: 64500, xp: 90300, lucent: 15480 });
    assert.equal(parsed.gainPerHour, 5000);
  });

  it('membaca kartu revamp (Lv. per trait, progress di baris berikutnya)', () => {
    const parsed = calc.parseHuntBotMessage(revampMessage());
    assert.ok(parsed);
    assert.deepEqual(parsed.traits.map(t => [t.key, t.level]), [
      ['efficiency', 215], ['duration', 124], ['cost', 5],
      ['gain', 200], ['exp', 200], ['radar', 119],
    ]);
    assert.deepEqual(parsed.traits.map(t => t.currentXp), [0, 3017, 0, 0, 0, 2716890]);
    assert.deepEqual(parsed.traits.map(t => t.levelXpMax), [null, 36706, null, null, null, 7887204]);
    assert.deepEqual(parsed.traits.map(t => t.maxed), [true, false, true, true, true, false]);
    assert.equal(parsed.ownedEssence, 2063169, 'bukan angka hewan dimiliki (1,932)');
    assert.deepEqual(parsed.autohunt, { animals: 3096, essence: 64500, xp: 90300, lucent: 15480 });
    assert.equal(parsed.gainPerHour, 5000);
  });

  it('mengenali trait dari emoji walau urutan blok diacak', () => {
    const message = revampMessage();
    const components = message.components[0].components;
    const traits = components.slice(4);
    message.components[0].components = [...components.slice(0, 4), ...traits.reverse()];
    const parsed = calc.parseHuntBotMessage(message);
    assert.ok(parsed);
    assert.deepEqual(parsed.traits.map(t => [t.key, t.level]), [
      ['efficiency', 215], ['duration', 124], ['cost', 5],
      ['gain', 200], ['exp', 200], ['radar', 119],
    ]);
  });

  it('tetap membaca kartu saat field intro dihapus', () => {
    const message = sampleMessage();
    message.components[0].components = message.components[0].components.slice(2);
    const parsed = calc.parseHuntBotMessage(message);
    assert.ok(parsed);
    assert.deepEqual(parsed.traits.map(t => t.level), [215, 124, 5, 200, 200, 86]);
  });

  it('accepts the Animal Essence label and normal embed fields', () => {
    const message = { id: '1', embeds: [{ title: 'Trait HuntBot', fields: [
      { name: 'A', value: 'Lvl 10 [100/200]' },
      { name: 'B', value: 'Lvl 20 [MAX]' },
      { name: 'C', value: 'Lvl 30 [0/100]' },
      { name: 'D', value: 'Lvl 40 [MAX]' },
      { name: 'E', value: 'Lvl 50 [10/20]' },
      { name: 'F', value: 'Lvl 60 [0/10]' },
      { name: 'Essence', value: 'Animal Essence - `1,234`' },
    ] }] };
    const parsed = calc.parseHuntBotMessage(message);
    assert.ok(parsed);
    assert.deepEqual(parsed.traits.map(t => t.level), [10, 20, 30, 40, 50, 60]);
    assert.equal(parsed.ownedEssence, 1234);
  });

  it('calculates remaining essence for the sample HuntBot', () => {
    const parsed = calc.parseHuntBotMessage(sampleMessage());
    const result = calc.calculate(parsed, {});
    assert.equal(result.total, 450884680804);
    assert.equal(result.remaining, 450884188341);
    assert.equal(result.rows.find(row => row.key === 'duration').cost, 7713299);
    assert.equal(result.rows.find(row => row.key === 'radar').cost, 450876967505);
  });

  it('supports per-trait and all-level targets', () => {
    const parsed = calc.parseHuntBotMessage(sampleMessage());
    assert.equal(calc.calculate(parsed, { targets: { radar: 250 } }).total, 3467330644);
    assert.equal(calc.calculate(parsed, { all: 100 }).total, 58624059);
    assert.equal(calc.calculate(parsed, { targets: { radar: '+25' } }).total, 122355160);
  });
});

describe('huntbot command parsing', () => {
  it('parses the command with the configured prefix or !', () => {
    assert.deepEqual(calc.parseCommand('!hbcalc radar=250', 'd'), { args: ['radar=250'] });
    assert.deepEqual(calc.parseCommand('dhbcalc', 'd'), { args: [] });
    assert.deepEqual(calc.parseCommand('! hbcalc', 'd'), { args: [] });
  });

  it('parses targets, relative levels, essence override, and source', () => {
    const options = calc.parseOptions(['radar=+25', 'all=100', 'essence=1,000,000', 'animals', '1575468906720657499']);
    assert.equal(options.targets.radar, '+25');
    assert.equal(options.all, '100');
    assert.equal(options.ownedEssence, 1000000);
    assert.equal(options.animals, true);
    assert.deepEqual(options.source, { type: 'id', id: '1575468906720657499' });
  });
});

describe('huntbot output and reactions', () => {
  it('keeps every embed page below 2000 characters', () => {
    const parsed = calc.parseHuntBotMessage(sampleMessage());
    const embeds = calc.buildCalculationEmbeds(calc.calculate(parsed, {}));
    assert.ok(embeds.length >= 1);
    for (const embed of embeds) {
      assert.ok(embed.toJSON().description.length < 2000);
    }
  });

  it('auto-reacts to a Lucy HuntBot message', async () => {
    const reactions = [];
    const message = sampleMessage({ react: async emoji => reactions.push(emoji) });
    assert.equal(await calc.autoReact(message), true);
    assert.deepEqual(reactions, ['📊']);
  });

  it('replies to a 📊 reaction with a strict payload', async () => {
    let payload;
    const message = sampleMessage({ reply: async value => { payload = value; } });
    const handled = await calc.handleReaction({ emoji: { name: '📊' }, message }, { id: 'user-1', bot: false });
    assert.equal(handled, true);
    assert.equal(payload.allowedMentions.parse.length, 0);
    assert.equal(payload.allowedMentions.repliedUser, false);
    const description = payload.embeds[0].toJSON().description;
    assert.match(description, /Total:/);
    assert.match(description, /Lucent:/);
    assert.doesNotMatch(description, /Cowoncy/i);
  });
});

describe('simulasi huntbot', () => {
  const parsed = {
    traits: [
      { key: 'efficiency', level: 215 },
      { key: 'duration', level: 123 },
      { key: 'cost', level: 5 },
      { key: 'gain', level: 78 },
      { key: 'exp', level: 114 },
      { key: 'radar', level: 0 },
    ],
    autohunt: { animals: 1.875, essence: 57.4, xp: 10, lucent: 110.4 },
  };
  const parsedBig = { ...parsed, autohunt: { animals: 3096, essence: 64500, xp: 90300, lucent: 15480 } };

  it('mengikuti model Lucy (hunts & rank)', () => {
    const sim = calc.simulate(parsed);
    assert.equal(sim.hunts, 3072);
    assert.equal(sim.total, 2);
    assert.equal(sim.byRank.common, 1);
    assert.equal(sim.byRank.uncommon, 1);
    assert.equal(sim.byRank.rare, 0);
    assert.equal(sim.byRank.epic, 0);
    assert.equal(sim.byRank.mythic, 0);
    assert.equal(sim.byRank.legendary, 0);
    assert.equal(sim.byRank.fabled, 0);
    assert.equal(sim.essence, 57);
    assert.equal(sim.cowoncy, 110);
  });

  it('cpatreon menambah pet 0,01% (chance)', () => {
    const originalRandom = Math.random;
    Math.random = () => 0;
    try {
      const sim = calc.simulate(parsed, { cpatreon: true });
      assert.equal(sim.efficiency, 240);
      assert.equal(sim.cpatreonCount, 1);
      assert.equal(sim.total, 3);
    } finally {
      Math.random = originalRandom;
    }
    Math.random = () => 0.99;
    try {
      const sim = calc.simulate(parsed, { cpatreon: true });
      assert.equal(sim.cpatreonCount, 0);
      assert.equal(sim.total, 2);
    } finally {
      Math.random = originalRandom;
    }
  });

  it('embed simulasi berisi author/footer/earnings', async () => {
    const embed = await calc.buildSimulationEmbed(calc.simulate(parsedBig), 'U');
    assert.match(embed.data.author.name, /U found/);
    assert.match(embed.data.footer.text, /No patreon/);
    assert.equal(embed.data.fields[0].name, 'Earnings');
    assert.match(embed.data.description, /:snail:/);
  });

  it('autohunt dibaca desimal (1,875 -> 1.875)', () => {
    const cardText = [
      'Lvl 215 [MAX] Efficiency',
      'Lvl 123 [MAX] Duration',
      'Lvl 5 [MAX] Cost',
      'Lvl 78 [MAX] Gain',
      'Lvl 114 [MAX] Experience',
      'Lvl 0 [0/50] Radar',
      'Max Autohunt 1,875 hewan 57,4 essence 3,2 xp 110,4 lucent',
    ].join('\n');
    const parsed = calc.parseHuntBotMessage({ author: { id: calc.LUCY_BOT_ID }, components: [{ type: 10, content: cardText }] });
    assert.equal(parsed.autohunt.animals, 1875);
    assert.equal(parsed.autohunt.essence, 574);
    assert.equal(parsed.autohunt.lucent, 1104);
  });

  it('rank u-m memakai emoji unicode, c memakai emoji kustom', async () => {
    const embed = await calc.buildSimulationEmbed(calc.simulate(parsedBig), 'U');
    assert.match(embed.data.description, /:snail:/);
    assert.match(embed.data.description, /baby.?chick/i);
  });

  it('simulasi mengedit pesan (update), bukan reply', async () => {
    const updates = [];
    calc.sessions.set('x', { parsed });
    const i = { customId: 'hbcalc:sim:x', member: { displayName: 'U' }, user: { username: 'U' }, update: async p => updates.push(p), reply: async p => updates.push(p) };
    await calc.handleButton(i);
    assert.equal(updates.length, 1);
    assert.ok(updates[0].embeds);
    calc.sessions.delete('x');
  });

  it('isButton mendeteksi tombol simulasi', () => {
    assert.equal(calc.isButton('hbcalc:sim:x'), true);
    assert.equal(calc.isButton('hbcalc:sim:x:cpatreon'), true);
    assert.equal(calc.isButton('other'), false);
  });
});
