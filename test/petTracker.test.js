const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const tracker = require('../src/services/petTracker');
const { parseFilters, startOfDayWib, normalizeRanks } = require('../src/commands/petTrack');
const { parsePrefixInput } = require('../src/commands/prefix');

const LUCY = '1438615298012872817';

const SAMPLE = [
  '**🌱 | nnneozen**, hunt diperkuat oleh <a:fgem3:1521964796365504562>`[160/1000]` <a:fgem1:1521964763976958023>`[16/100]` <a:fgem2:1521964779055349770>`[160/1000]` !',
  '**<:blank:1522595651571941560> |** Kamu menemukan: :bee: :bee: :bee: :bug: :bug: :bug: :baby_chick: :baby_chick: :baby_chick: :baby_chick: :chipmunk: :chipmunk: :mouse2: :mouse2: :rabbit2: :rooster: :rooster: :rooster: :pig2: :sheep:',
  '<:blank:1522595651571941560> **|** <:void2:1555618530576048239> <a:ulquiorracifer:1554853965907361822> <:ellie:1548685666517516298> mendapatkan **1826xp**!',
].join('\n');

function msg(overrides = {}) {
  return {
    id: 'm1',
    author: { id: LUCY, bot: true },
    guildId: 'g1',
    channelId: 'c1',
    createdTimestamp: 1796130995923,
    content: SAMPLE,
    guild: { members: { cache: new Map() } },
    ...overrides,
  };
}

describe('petTracker parse', () => {
  it('mengambil 20 pet dari baris "Kamu menemukan:" saja', () => {
    const finds = tracker.parseFinds(msg());
    assert.equal(finds.length, 20);
    assert.equal(finds[0].petName, 'Bee');
    assert.equal(finds[0].rank, 'common');
    assert.ok(finds.some(f => f.petName === 'Chick'));
    assert.ok(finds.some(f => f.petName === 'Pig' && f.rank === 'rare'), 'pig = rare');
    assert.ok(!finds.some(f => f.petName === 'Ellie'), 'pet tim tidak ikut');
  });

  it('memetakan spesies unicode ke rank yang benar', () => {
    const { speciesInfo } = require('../src/utils/petRanks');
    assert.equal(speciesInfo('pig2').rank, 'rare');
    assert.equal(speciesInfo('cow2').rank, 'rare');
    assert.equal(speciesInfo('sheep').rank, 'rare');
    assert.equal(speciesInfo('baby_chick').rank, 'uncommon');
    assert.equal(speciesInfo('chipmunk').rank, 'uncommon');
    assert.equal(speciesInfo('rooster').rank, 'uncommon');
    assert.equal(speciesInfo('bug').rank, 'common');
    assert.equal(speciesInfo('lawliet').rank, 'cpatreon', 'dari JSON dex');
  });

  it('rank emoji custom dari prefiks nama', () => {
    assert.equal(tracker.rankFromName('dgorilla'), 'distorted');
    assert.equal(tracker.stripPrefix('dgorilla'), 'Gorilla');
    assert.equal(tracker.rankFromName('cdog'), 'common');
    assert.equal(tracker.stripPrefix('cdog'), 'Dog');
    assert.equal(tracker.rankFromName('hbee'), 'hidden');
    assert.equal(tracker.rankFromName('pgorilla'), 'patreon');
    assert.equal(tracker.rankFromName('cpgorilla'), 'cpatreon');
    assert.equal(tracker.rankFromName('gpanda'), 'gem');
    assert.equal(tracker.stripPrefix('gpanda'), 'Panda');
    assert.equal(tracker.rankFromName('gorilla'), 'fabled', 'dex menang');
    assert.equal(tracker.rankFromName('dog'), 'rare', 'dex menang');
  });

  it('memakai rank Fanny dari database dex, bukan awalan huruf f', () => {
    const dexStore = require('../src/utils/animalDexStorage');
    const original = dexStore.resolveAnimal;
    dexStore.resolveAnimal = name => (String(name).toLowerCase() === 'fanny' ? { rank: 'cpatreon' } : original.call(dexStore, name));
    try {
      const finds = tracker.parseFoundList('<:fanny:1578081855880568842>');
      assert.equal(finds[0].petName, 'Fanny');
      assert.equal(finds[0].rank, 'cpatreon');
      assert.equal(tracker.rankFromName('fanny'), 'cpatreon');
    } finally {
      dexStore.resolveAnimal = original;
    }
  });

  it('nama pet baru yang belum ada di dex tidak ditebak sebagai fabled', () => {
    assert.equal(tracker.rankFromName('futuristicpet'), 'unknown');
  });

  it('parseCatch membaca rank + pet dari pesan catch tunggal', () => {
    const catchMsg = '**🌱 | ឵឵** spent 5 <:cowoncy:416043450337853441> and caught a **special** <:special:427935192137859073> <a:2026sept_midautumn:1544270989716627538>!\n<:blank:427371936482328596> **|** <:sue:842340961379549214> gained **500xp**!';
    const caught = tracker.parseCatch(msg({ content: catchMsg }));
    assert.equal(caught.rank, 'special');
    assert.equal(caught.petName, '2026sept_midautumn');
    assert.equal(caught.emoji, '<a:2026sept_midautumn:1544270989716627538>');
  });

  it('parseFoundList campuran shortcode dan emoji custom', () => {
    const finds = tracker.parseFoundList(':bee: <a:dgorilla:123> :bug:');
    assert.deepEqual(finds.map(f => f.petName), ['Bee', 'Gorilla', 'Bug']);
    assert.deepEqual(finds.map(f => f.rank), ['common', 'distorted', 'common']);
  });

  it('mengabaikan pesan crate (bukan hunt)', () => {
    const crate = '**x**, membuka 20 Weapon Crate\ndan menemukan: <:rgaxe:1541871469745938536>';
    assert.equal(tracker.parseFinds(msg({ content: crate })), null);
  });

  it('rank dari dex menang atas prefiks (dowan_ha = cpatreon)', () => {
    assert.equal(tracker.rankFromName('dowan_ha'), 'cpatreon');
    const finds = tracker.parseFoundList('<:dowan_ha:1545621433814753401>');
    assert.equal(finds[0].rank, 'cpatreon');
    assert.equal(finds[0].petName, 'Dowan Ha');
  });

  it('membaca gem pet (gpanda) dan melewati item gem', () => {
    const finds = tracker.parseFoundList(':bee: <a:gpanda:1> <a:fgem1:2>');
    assert.deepEqual(finds.map(f => f.petName), ['Bee', 'Panda']);
    assert.deepEqual(finds.map(f => f.rank), ['common', 'gem']);
  });

  it('mengambil username dari header hunt', () => {
    assert.equal(tracker.usernameFrom('**🌱 | nnneozen**, hunt diperkuat oleh x'), 'nnneozen');
  });
});

describe('petTrack rank letters & command alias', () => {
  it('menormalisasi huruf rank', () => {
    assert.deepEqual(normalizeRanks(['S', 'M', 'H']), ['special', 'mythic', 'hidden']);
    assert.deepEqual(normalizeRanks(['special', 'mitik', 'x']), ['special', 'mythic']);
    assert.deepEqual(normalizeRanks(['CP', 'P', 'D']), ['cpatreon', 'patreon', 'distorted']);
    assert.deepEqual(normalizeRanks(['B']), [], 'Botrank tidak dipakai');
  });

  it('memakai token emoji rank asli (bukan unicode)', () => {
    const { rankEmoji } = require('../src/utils/petRanks');
    assert.equal(rankEmoji('special'), '<:special:1524011571062243469>');
    assert.equal(rankEmoji('hidden'), '<a:hidden:1541933814690087002>');
    assert.equal(rankEmoji('cpatreon'), '<a:cpatreon:1541932219772313661>');
    assert.ok(rankEmoji('epic').startsWith('<'), 'epic harus emoji custom');
  });

  it('dpt dikenali sebagai pettrack (rawSub=pt)', () => {
    assert.deepEqual(parsePrefixInput('dpt', 'd'), { sub: 'pettrack', rawSub: 'pt', args: [] });
    assert.deepEqual(
      parsePrefixInput('d pettrack list add S M H', 'd'),
      { sub: 'pettrack', rawSub: 'pettrack', args: ['list', 'add', 'S', 'M', 'H'] },
    );
  });
});

describe('petTrack filters', () => {
  it('parse rank/from/to/page', () => {
    const filters = parseFilters(['rank:fabled', 'from:2026-11-01', 'to:2026-12-01', 'page:2']);
    assert.equal(filters.rank, 'fabled');
    assert.equal(filters.page, 2);
    assert.equal(filters.from, Date.UTC(2026, 10, 1) - 7 * 3600 * 1000);
    assert.equal(filters.to, Date.UTC(2026, 11, 1) - 7 * 3600 * 1000 + 24 * 3600 * 1000 - 1);
  });

  it('filter gems / nogems', () => {
    assert.equal(parseFilters(['gems']).gems, true);
    assert.equal(parseFilters(['nogems']).gems, false);
    assert.equal(parseFilters(['R', 'gems']).gems, true);
    assert.equal(parseFilters(['gems:with']).gems, true);
    assert.equal(parseFilters(['gems:without']).gems, false);
  });

  it('startOfDayWib mendukung DD-MM-YYYY', () => {
    assert.equal(startOfDayWib('01-11-2026'), Date.UTC(2026, 10, 1) - 7 * 3600 * 1000);
  });
});

describe('pet tracker — catch setelah menangkap', () => {
  it('mengambil pet yang ditangkap, bukan pet yang dikorbankan', () => {
    const catchMsg = '**🌱 | nnneozen** menghabiskan 5 <:lucent:1564869646199558184>**cpatreon** <a:cpatreon:1541932219772313661> dan menangkap <:blackman:1545620001522983022>!\n<:blank:1522595651571941560> **|** <:void2:1555618530576048239> <a:ulquiorracifer:1554853965907361822> <:ellie:1548685666517516298> mendapatkan **22000xp**!';
    const caught = tracker.parseCatch(msg({ content: catchMsg }));
    assert.equal(caught.petName, 'blackman');
    assert.equal(caught.emoji, '<:blackman:1545620001522983022>');
    assert.equal(caught.rank, 'cpatreon', 'rank blackman dari dex');
  });
});

describe('pet tracker — atribusi nama header', () => {
  it('fetch member by name bila tidak ada di cache', async () => {
    const member = { id: 'u1', displayName: 'yang lelang petku ku ban', user: { username: 'x' } };
    const guild = {
      members: {
        cache: { find: () => undefined },
        fetch: async ({ query }) => ({ first: () => (query === 'yang lelang petku ku ban' ? member : null) }),
      },
    };
    const message = {
      guild, guildId: 'g', channelId: 'c',
      content: '**🌱 | yang lelang petku ku ban**, hunt diperkuat oleh <a:fgem2:1>`[250/1000]` !\n**<:blank:2> |** Kamu menemukan: :bee:',
    };
    const entry = await tracker.attributeEntry(message);
    assert.equal(entry.userId, 'u1');
    assert.equal(entry.name, 'yang lelang petku ku ban');
  });

  it('null bila member dan pending tidak ada', async () => {
    const guild = { members: { cache: { find: () => undefined }, fetch: async () => ({ first: () => null }) } };
    const message = { guild, guildId: 'g2', channelId: 'c2', content: '**🌱 | nobody**, Kamu menemukan: :bee:' };
    assert.equal(await tracker.attributeEntry(message), null);
  });
});

describe('pet tracker — atribusi gagal tidak melempar', () => {
  it('log memakai nama header, bukan variabel undefined', async () => {
    const message = msg({
      id: 'm-nolog',
      guildId: 'g-nolog',
      channelId: 'c-nolog',
      guild: { members: { cache: { find: () => undefined } } },
    });
    await assert.doesNotReject(() => tracker.handleMessage(message));
    assert.equal(await tracker.handleMessage(message), false);
  });
});
