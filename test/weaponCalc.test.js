const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const calc = require('../src/services/weaponCalc');

const LUCY = '1438615298012872817';
const IMAGE = 'https://cdn.discordapp.com/emojis/1541880874210041997.png';

const CARD = [
  '## Poison Dagger milik nnneozen',
  '**Nama:** Poison Dagger',
  '**Pemilik:** @nnneozen',
  '**ID:** `NZ1`',
  '**Nilai Jual:** 15000',
  '**Kualitas:** <a:legendary:1521986904222990356> 99%',
  '**Kerusakan:** `WORN`',
  '**Biaya WP:** 100 <:wp:1523723591194120354>',
  '**Deskripsi:** Memberikan **100%** dari <:att:1541928417069375498> Physical Attack kamu kepada satu musuh dan memberikan <:poison:1541832883881246900> **Poison** selama 3 giliran.',
  '',
  '<:poison:1541832883881246900> **Poison** - Memberikan damage sebesar **50%** dari <:mg:1523723618016563210>MAG kamu sebagai <:poison:1541832883881246900> damage murni di akhir giliran.',
  '',
  '<:lgslayer:1552764447796494337> **Giant Slayer** - Berikan **24.55%** damage lebih besar kepada boss.',
  '-# Perubahan Reroll: 7 | Percobaan Reroll: 153',
].join('\n');

function weaponMessage(content = CARD, authorId = LUCY, withImage = true) {
  const section = {
    type: 9,
    components: [{ type: 10, content }],
  };
  if (withImage) section.accessory = { type: 11, media: { url: IMAGE } };
  return {
    id: '1576954343247323147',
    author: { id: authorId, bot: true },
    components: [{ type: 17, components: [section] }],
  };
}

describe('parse kartu weapon Lucy', () => {
  it('membaca field utama, gambar, dan token emoji', () => {
    const card = calc.parseWeaponCard(weaponMessage());
    assert.equal(card.name, 'Poison Dagger');
    assert.equal(card.owner, 'nnneozen');
    assert.equal(card.code, 'NZ1');
    assert.equal(card.sell, 15000);
    assert.equal(card.quality, 99);
    assert.equal(card.image, IMAGE);
    assert.ok(card.tokens.includes('<:poison:1541832883881246900>'));
  });

  it('mengabaikan pesan yang bukan kartu weapon', () => {
    assert.equal(calc.parseWeaponCard(weaponMessage('## Bukan kartu')), null);
    assert.equal(calc.parseWeaponCard(weaponMessage(CARD, '123')), null);
  });
});

describe('perhitungan quality weapon', () => {
  it('membalik nilai kartu menjadi quality tiap slot', () => {
    const result = calc.calculate(calc.parseWeaponCard(weaponMessage()));
    assert.deepEqual(result.weaponValues, [100, 100, 100]);
    assert.equal(result.passiveValues.length, 1);
    assert.ok(Math.abs(result.passiveValues[0] - 97) < 1e-9);
    assert.equal(result.average, 99.25);
    assert.equal(result.maxQuality, 100);
    assert.equal(result.passiveMin, 75);
  });

  it('membuat blueprint hanya dengan quality non-default', () => {
    const result = calc.calculate(calc.parseWeaponCard(weaponMessage()));
    assert.equal(result.blueprint, 'pdagger gslay 97');
  });

  it('membagi peluang reroll pasif ke rank yang mungkin', () => {
    const result = calc.calculate(calc.parseWeaponCard(weaponMessage()));
    const total = result.rerollChances.reduce((sum, row) => sum + row.chance, 0);
    assert.ok(Math.abs(total - 1) < 1e-9);
  });

  it('pasif bertingkat (Sturdy) memakai tier dari nilai kartu', () => {
    const card = [
      '## Withering Staff milik nnneozen',
      '**Nama:** Withering Staff',
      '**ID:** `WS1`',
      '**Kualitas:** <a:fabled:1521986967674290411> 100%',
      '**Kerusakan:** `PRISTINE`',
      '**Biaya WP:** 140 <:wp:1523723591194120354>',
      '**Deskripsi:** Memberikan **95%** dari <:mg:1523723618016563210>MAG kamu kepada satu musuh.',
      '',
      '<:sturdy:1586810719079370832> **Sturdy** - Sekali per battle, serangan langsung fatal menyisakan **4%** dari HP maksimum.',
    ].join('\n');
    const result = calc.calculate(calc.parseWeaponCard(weaponMessage(card)));
    const sturdy = result.passiveSlots.find(slot => slot.def.name === 'Sturdy');
    assert.ok(sturdy, 'Sturdy terbaca dari kartu');
    assert.deepEqual(sturdy.slots.map(slot => [slot.value, slot.quality]), [[4, 50]], '4% = Rare, tengah 40-60');
    assert.match(result.blueprint, /sturdy 50/);
    assert.ok(Number.isFinite(result.average), 'rata-rata tetap angka');
  });
});

describe('tampilan ringkasan dan detail', () => {
  it('ringkasan memakai kualitas saat ini (bukan max) dan blueprint inline code', () => {
    const result = calc.calculate(calc.parseWeaponCard(weaponMessage()));
    const summary = calc.summaryText(result);
    assert.match(summary, /\*\*99%\*\*/);
    assert.doesNotMatch(summary, /max/);
    assert.match(summary, /`pdagger gslay 97`/);
  });

  it('detail membuang kepemilikan, WP, reroll, kerusakan, dan Quality ranges', () => {
    const result = calc.calculate(calc.parseWeaponCard(weaponMessage()));
    const text = calc.detailSections(result).join('\n');
    assert.match(text, /Kualitas/);
    assert.match(text, /Nilai Jual/);
    assert.doesNotMatch(text, /Quality ranges/);
    assert.match(text, /Breakdown/);
    assert.match(text, /Passive reroll chances/);
    assert.match(text, /99%/);
    assert.doesNotMatch(text, /99\.25/);
    assert.doesNotMatch(text, /Pemilik/);
    assert.doesNotMatch(text, /Biaya WP/);
    assert.doesNotMatch(text, /Kerusakan/);
    assert.doesNotMatch(text, /Reroll: 7/);
  });

  it('detail punya footer blueprint dalam inline code', () => {
    const result = calc.calculate(calc.parseWeaponCard(weaponMessage()));
    const sections = calc.detailSections(result);
    assert.equal(sections[sections.length - 1], '-# `pdagger gslay 97`');
  });

  it('label stat memakai emoji, bukan teks', () => {
    const result = calc.calculate(calc.parseWeaponCard(weaponMessage()));
    const breakdown = calc.detailSections(result).find(section => section.startsWith('### Breakdown'));
    assert.doesNotMatch(breakdown, /\bATT\b/);
    assert.doesNotMatch(breakdown, /Poison/);
    assert.doesNotMatch(breakdown, /Giant Slayer/);
  });

  it('ringkasan memakai Components V2 biru + tombol Detail', () => {
    const result = calc.calculate(calc.parseWeaponCard(weaponMessage()));
    const summary = calc.buildSummaryContainer(result, '123').toJSON();
    assert.equal(summary.type, 17);
    assert.equal(summary.accent_color, 0x3498db);
    const button = summary.components.find(c => c.type === 1).components[0];
    assert.equal(button.label, 'Detail');
    assert.equal(button.custom_id, 'weapon_detail:123');
  });

  it('pesan kedaluwarsa: abu-abu, tombol disabled, ada tanda kedaluwarsa', () => {
    const expired = calc.buildExpiredContainer('**99%**｜`pdagger gslay 97`', '123').toJSON();
    assert.equal(expired.type, 17);
    assert.equal(expired.accent_color, 0x4f545c);
    const text = expired.components.find(c => c.type === 10);
    assert.match(text.content, /kedaluwarsa/);
    const button = expired.components.find(c => c.type === 1).components[0];
    assert.equal(button.disabled, true);
    assert.equal(button.custom_id, 'weapon_detail:123');
  });

  it('detail menyertakan gambar senjata dan tanpa tombol', () => {
    const result = calc.calculate(calc.parseWeaponCard(weaponMessage()));
    const detail = calc.buildDetailContainer(result).toJSON();
    assert.equal(detail.type, 17);
    const section = detail.components.find(c => c.type === 9);
    assert.ok(section, 'header section');
    assert.equal(section.accessory.media.url, IMAGE);
    assert.ok(!detail.components.some(c => c.type === 1), 'tanpa action row');
  });
});

const GAXE = [
  '## Glacial Axe milik nnneozen',
  '**Nama:** Glacial Axe',
  '**Pemilik:** @nnneozen',
  '**ID:** `3KIF`',
  '**Tipe:** `BOSS`',
  '**Nilai Jual:** 250',
  '**Kualitas:** <:uncommon:1521986825307029614> 28%',
  '**Kerusakan:** `WORN`',
  '**Biaya WP:** 246 <:wp:1523723591194120354>',
  '**Deskripsi:** Berikan **46.6%** dari <:att:1541928417069375498>STR kamu kepada lawan secara acak dan berikan **Freeze** selama 2 giliran',
  '',
  '<:freeze:1541832584869314692> **Freeze** - Membekukan musuh. Musuh tersebut tidak dapat menyerang pada giliran berikutnya.',
  '',
  '<:usac:1541919898576617472> **Sacrifice** - Saat hewan ini mati, sembuhkan rekan satu tim sebesar **31.25%** dari <:hp:1541928276165922906>HP maksimalnya dan pulihkan **24%** dari <:wp:1523723591194120354>WP maksimalnya',
  '<:ufarmor:1550617437656055919> **Frost Armor** - Saat kamu menerima damage, berikan **12.5** <:frostbite:1550622145309311059>Frostbite kepada penyerang. Saat mencapai 100 stack, berikan 1 stack <:freeze:1541832584869314692>Freeze kepada target.',
].join('\n');

describe('efek pasif tanpa tanda persen', () => {
  it('Frost Armor membaca 12.5 dan quality 25%, total 28%', () => {
    const result = calc.calculate(calc.parseWeaponCard(weaponMessage(GAXE)));
    const frarm = result.passiveSlots.find(p => p.def.name === 'Frost Armor');
    assert.equal(frarm.slots[0].value, 12.5);
    assert.equal(frarm.slots[0].quality, 25);
    assert.equal(result.blueprint, 'gaxe 33,14 sac 25,45 frarm 25');
    assert.equal(Math.round(result.average), 28);
  });
});

describe('autoRespond freshness', () => {
  it('tidak mengirim calc untuk kartu lama, tapi mengirim untuk kartu baru', async () => {
    const sent = [];
    const old = weaponMessage();
    old.id = 'old-card';
    old.createdTimestamp = Date.now() - 60 * 60 * 1000;
    old.channel = { send: async payload => { sent.push(payload); return { id: 'm-old', edit: async () => {} }; } };
    assert.equal(await calc.autoRespond(old), false);
    assert.equal(sent.length, 0);

    const fresh = weaponMessage();
    fresh.id = 'fresh-card';
    fresh.createdTimestamp = Date.now();
    fresh.channel = { send: async payload => { sent.push(payload); return { id: 'm-fresh', edit: async () => {} }; } };
    assert.equal(await calc.autoRespond(fresh), true);
    assert.equal(sent.length, 1);
  });
});

const BRIAR = [
  '## Briar-Heart Staff milik nnneozen',
  '**Nama:** Briar-Heart Staff',
  '**Pemilik:** @nnneozen',
  '**ID:** `34IP`',
  '**Tipe:** `BOSS`',
  '**Nilai Jual:** 600',
  '**Kualitas:** <:epic:1521986864444084224> 68%',
  '**Kerusakan:** `WORN`',
  '**Biaya WP:** 170 <:wp:1523723591194120354>',
  '**Deskripsi:** Di awal giliran, berikan **Thorn Tether** kepada sekutumu selama 2 giliran.',
  '',
  '<:tether:1552760335734153297> **Thorn Tether** - Buat tether dari pemilik senjata ke hewan ini. Pemilik menyerap **47.25%** dari damage yang diterima target, tetapi juga mencegat **28.2%** dari healing dan **26.7%** dari replenishing dari target.',
  '',
  '<:rkkaze:1541912039079940189> **Kamikaze** - Saat hewan ini mati, berikan damage sebesar **60.75%** dari HP maksimalnya.',
  '<:esac:1541919973252006039> **Sacrifice** - Saat hewan ini mati, sembuhkan rekan satu tim sebesar **36.75%** dari HP maksimalnya dan pulihkan **31.4%** dari WP maksimalnya.',
  '-# Perubahan Reroll: 1 | Percobaan Reroll: 13',
].join('\n');

describe('weapon ability berupa buff', () => {
  it('tidak dobel dengan weaponSlots dan blueprint memakai nilai buff', () => {
    const card = calc.parseWeaponCard(weaponMessage(BRIAR));
    const result = calc.calculate(card);
    assert.equal(result.weaponSlots.length, 0);
    assert.deepEqual(result.buffSlots[0].slots.map(slot => slot.value), [47.25, 28.2, 26.7]);
    assert.equal(result.blueprint, 'bhstaff 89,82,67,70 kkaze 43 sac 47,82');
    const text = calc.detailSections(result).join('\n');
    assert.doesNotMatch(text, /Stat senjata tidak terbaca/);
    assert.doesNotMatch(text, /\*\*\?\*\*/);
  });
});

describe('kartu Armor of Retribution', () => {
  const MAIN = [
    '## Armor of Retribution milik nnneozen',
    '**Nama:** Armor of Retribution',
    '**Pemilik:** @nnneozen',
    '**ID:** `70BI`',
    '**Nilai Jual:** <:lucent:1564869646199558184> 600 / <:shards:1521955738950439032> 25',
    '**Kualitas:** <:epic:1521986864444084224> 72%',
    '**Kerusakan:** `WORN`',
    '**Biaya WP:** 141 <:wp:1523723591194120354>',
  ].join('\n');
  const DESC = [
    '### __Deskripsi__',
    'Meningkatkan <:pr:1541928475454079077> PR dan <:mr:1523723644243804281> MR sebesar **13.7%**. '
      + 'Saat terkena serangan langsung, pantulkan **25%** damage yang diterima sebagai damage murni dan berikan '
      + '<:vdisruption:1586798058182549776> **Vital Disruption** selama 2 giliran. Skill aktif memberi '
      + '<:protection:1586797793341870201> **Protection** kepada tim selama 2 giliran dan mengalihkan **46%** '
      + 'damage sekutu ke pemakai.',
    '> <:protection:1586797793341870201> __**Protection**__ - Pemakai armor menanggung **46%** dari damage yang diterima sekutu ini.',
    '> <:vdisruption:1586798058182549776> __**Vital Disruption**__ - Mengurangi pemulihan '
      + '<:hp:1541928276165922906> HP dan <:wp:1523723591194120354> WP yang diterima sebesar **30%**.',
    '',
    '<:mconser:1571810194281992253> __**Conservation**__ - Mengurangi biaya <:wp:1523723591194120354>WP saat menggunakan weapon sebesar **18.5%**.',
  ].join('\n');

  function result() {
    const message = {
      id: '1586855731607371952',
      author: { id: LUCY },
      components: [{
        type: 17,
        components: [{ type: 10, content: MAIN }, { type: 10, content: DESC }],
      }],
    };
    return calc.calculate(calc.parseWeaponCard(message));
  }

  it('membaca PR, MR, dan persen damage yang dialihkan dari deskripsi', () => {
    const calcResult = result();
    assert.deepStrictEqual(
      calcResult.weaponSlots.map(slot => [slot.statKey, slot.value, Math.round(slot.quality)]),
      [['pr', 13.7, 37], ['mr', 13.7, 37], ['protection', 46, 84]],
    );
    assert.deepStrictEqual(
      calcResult.buffSlots[0].slots.map(slot => [slot.value, Math.round(slot.quality)]),
      [[46, 84]],
    );
    assert.equal(calcResult.mana.value, 141);
    assert.deepStrictEqual(
      calcResult.passiveSlots.map(slot => [slot.def.name, slot.slots[0].value]),
      [['Conservation', 18.5]],
    );
    assert.deepStrictEqual(calcResult.warnings, []);
  });

  it('kualitas rata-rata sama dengan kartu Lucy (72%)', () => {
    const calcResult = result();
    assert.equal(Math.round(calcResult.average), 72);
    assert.equal(Math.round(calcResult.maxQuality), 74);
    assert.equal(Math.round(calcResult.passiveMin), 57);
    assert.equal(calcResult.blueprint, 'armorretribution 37,37,84,84,100 conserve 90');
  });

  it('breakdown menampilkan enam baris termasuk PR, MR, dan Protection', () => {
    const detail = calc.detailSections(result()).join('\n');
    assert.match(detail, /<:pr:[^>]+> \*\*13\.7\*\* \(Range: 10-20/);
    assert.match(detail, /<:mr:[^>]+> \*\*13\.7\*\* \(Range: 10-20/);
    assert.match(detail, /\*\*46\*\* \(Range: 25-50/);
    assert.match(detail, /<:wp:[^>]+> \*\*141\*\* \(Range: 250-150/);
    assert.match(detail, /\*\*18\.5\*\* \(Range: 5-20/);
    assert.match(detail, /\*\*72%\*\*/);
  });
});
