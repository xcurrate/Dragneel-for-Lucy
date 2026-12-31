const test = require('node:test');
const assert = require('node:assert');

const passives = require('../src/data/passiveData');

test('memuat 31 pasif dengan id unik', () => {
  const all = passives.all();
  assert.equal(all.length, 31);
  const ids = all.map(p => p.id).sort((a, b) => a - b);
  assert.equal(new Set(ids).size, 31, 'id tidak boleh duplikat');
  // Giant Slayer (22) sampai Resonance (28), lalu Purification (29),
  // Conservation (30), dan Sturdy (31).
  // Id lama tidak boleh bergeser karena dipakai penyimpanan tim.
  assert.deepEqual(ids, Array.from({ length: 31 }, (_, i) => i + 1));
  assert.equal(new Set(all.map(p => p.name)).size, 31, 'nama tidak boleh duplikat');
});

test('setiap pasif punya kategori yang dikenal dan qualityList tidak kosong', () => {
  for (const p of passives.all()) {
    assert.ok(passives.categories[p.category], `${p.name}: kategori ${p.category} tidak dikenal`);
    assert.ok(p.qualityList.length > 0, `${p.name}: qualityList kosong`);
    for (const [min, max] of p.qualityList) {
      assert.ok(Number.isFinite(min) && Number.isFinite(max), `${p.name}: range tidak valid`);
      // Rentang menurun sah bila sumber memang menyebut nilai yang TURUN pada
      // quality tinggi (Swarm: biaya WP 8 -> 2). Wajib ada catatan agar tidak
      // lolos sebagai salah ketik.
      if (min > max) assert.ok(p.qualityNote, `${p.name}: range menurun tanpa qualityNote`);
    }
  }
});

test('statsAt mengikuti interpolasi min + (max-min)*q/100', () => {
  assert.deepEqual(passives.statsAt(passives.get('Strength'), 0), [5]);
  assert.deepEqual(passives.statsAt(passives.get('Strength'), 50), [12.5]);
  assert.deepEqual(passives.statsAt(passives.get('Strength'), 100), [20]);
  // Dua stat (peluang, bonus) pada Critical.
  assert.deepEqual(passives.statsAt(passives.get('Critical'), 50), [20, 37.5]);
  assert.deepEqual(passives.statsAt(passives.get('Sacrifice'), 100), [50, 35]);
});

test('statsAt menjepit quality di luar 0-100', () => {
  assert.deepEqual(passives.statsAt(passives.get('Thorns'), -20), [15]);
  assert.deepEqual(passives.statsAt(passives.get('Thorns'), 999), [35]);
});

test('get menerima id maupun nama tanpa peduli huruf besar/kecil', () => {
  assert.equal(passives.get(7).name, 'Lifesteal');
  assert.equal(passives.get('lifesteal').id, 7);
  assert.equal(passives.get('MANA TAP').id, 9);
  assert.equal(passives.get(999), null);
  assert.equal(passives.get('tidak ada'), null);
});

test('pasif pengubah stat memakai hook alterStats, sisanya hook battle', () => {
  const statPassives = passives.byCategory('stat').filter(p => p.hooks.includes('alterStats'));
  assert.equal(statPassives.length, 6);
  for (const p of statPassives) assert.deepEqual(p.hooks, ['alterStats'], p.name);
  for (const p of passives.byCategory('damage')) assert.ok(!p.hooks.includes('alterStats'), p.name);
});

test('Knowledge satu-satunya pasif tanpa efek battle', () => {
  assert.equal(passives.byCategory('utility').length, 1);
  const knowledge = passives.get('Knowledge');
  assert.equal(knowledge.category, 'utility');
  assert.deepEqual(knowledge.hooks, []);
});

test('Sturdy memakai nilai per tier 1-10% dan unik per weapon', () => {
  const sturdy = passives.get('Sturdy');
  assert.equal(sturdy.id, 31);
  assert.equal(passives.get('sturdy').id, 31);
  assert.equal(passives.get('stur').id, 31);
  assert.equal(sturdy.unique, true);
  assert.deepEqual(sturdy.qualityList, [[1, 10]]);
  assert.deepEqual(sturdy.rankValues, [1, 2, 4, 5, 7, 8, 10]);
  assert.deepEqual(sturdy.hooks, ['preventLethal']);
  assert.equal(passives.hasMechanic(31), true);
  // C 1% · U 2% · R 4% · E 5% · M 7% · L 8% · F 10%
  assert.deepEqual(
    [0, 30, 50, 70, 87, 96, 100].map(quality => passives.statsAt(sturdy, quality)[0]),
    [1, 2, 4, 5, 7, 8, 10],
  );
  assert.deepEqual(passives.all().filter(p => p.fixedEffect), [], 'tidak ada pasif efek tetap lagi');
  assert.deepEqual(passives.all().filter(p => p.unique).map(p => p.name).sort(), ['Double Strike', 'Sturdy']);
});

test('pasif bertingkat selalu punya 7 nilai (satu per rank)', () => {
  for (const passive of passives.all().filter(p => p.rankValues)) {
    assert.equal(passive.rankValues.length, 7, `${passive.name}: rankValues harus 7`);
  }
});
