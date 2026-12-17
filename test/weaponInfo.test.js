const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveWeapon, weaponInfo, formatWeapon, formatEmbed, statAt } = require('../src/commands/weaponInfo');

test('resolve senjata lewat id, nama, alias', () => {
  assert.equal(resolveWeapon('133').name, 'Witching Hour');
  assert.equal(resolveWeapon('130').name, 'Witching Hour');
  assert.equal(resolveWeapon('witching').name, 'Witching Hour');
  assert.equal(resolveWeapon('whour').name, 'Witching Hour');
  assert.equal(resolveWeapon('tidak-ada'), null);
});

test('info 100% memakai nilai maksimum range', () => {
  const info = weaponInfo(resolveWeapon('133'));
  assert.equal(info.manaCost, 130);
  assert.deepEqual(info.stats, [45, 25, 50, 25]);
  assert.equal(info.buffs[0].name, 'Midnight Curse');
  assert.deepEqual(info.buffs[0].values, [45, 25, 50, 25]);
});

test('statAt interpolasi dan clamp', () => {
  assert.equal(statAt([20, 45], 0), 20);
  assert.equal(statAt([20, 45], 100), 45);
  assert.equal(statAt([20, 45], 50), 33);
  assert.equal(statAt([20, 45], 200), 45);
});

test('format memuat nama, biaya, dan buff', () => {
  const text = formatWeapon(resolveWeapon('133'));
  assert.ok(text.includes('Witching Hour'));
  assert.ok(text.includes('Biaya WP (100%):** 130'));
  assert.ok(text.includes('Midnight Curse'));
});

test('embed berisi Ability, Effect, Stats', () => {
  const json = formatEmbed(resolveWeapon('133')).toJSON();
  assert.ok(json.title.includes('Witching Hour'));
  assert.ok(json.footer.text.includes('witchinghour'));
  const names = json.fields.map(f => f.name);
  assert.deepEqual(names, ['Ability', 'Effect', 'Stats']);
  assert.ok(json.fields[2].value.includes('1=45'));
});
