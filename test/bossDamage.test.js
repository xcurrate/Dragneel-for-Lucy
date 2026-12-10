const test = require('node:test');
const assert = require('node:assert/strict');
const bossDamage = require('../src/services/bossDamage');

const LUCY = '1438615298012872817';
const GUILD = {
  id: 'b1', guildId: 'g1', channelId: 'c1', createdTimestamp: 1000, author: { id: LUCY },
  components: [{ type: 17, components: [
    { type: 10, content: '## <:lucy_think:1> Guild Boss Telah Muncul!' },
    { type: 10, content: '`Rank` `Damage` `Username`\n`1   ` `57,358` [@vhi.exe](https://discord.com/users/919978079445733426) `⚔️`\n`2   ` `54,820` [@xruntr](https://discord.com/users/1543225873711366147) `⚔️`' },
    { type: 10, content: '-# Berakhir <t:1796894851:R> • <:fighter_dim:1> **4** fighter • <:skull_dim:1> **208,642** total damage' },
  ] }],
};
const GLOBAL = { ...GUILD, id: 'b2', components: [{ type: 17, components: [
  { type: 10, content: '## <:lucy_think:1> Global Raid Boss Telah Muncul!' },
  { type: 10, content: '`Rank` `Damage` `Username`\n`1   ` `72,140` [@orekihoutarou4191](https://discord.com/users/983712916614291478) `⚔️`\n`2   ` `57,358` [@vhi.exe](https://discord.com/users/919978079445733426) `⚔️`' },
  { type: 10, content: '-# **24** fighter • **311,986** total damage' },
] }] };

test('parse kartu guild boss', () => {
  const boss = bossDamage.parseBossCard(GUILD);
  assert.equal(boss.kind, 'guild');
  assert.equal(boss.fighters, 4);
  assert.equal(boss.totalDamage, 208642);
  assert.equal(boss.entries.length, 2);
  assert.deepEqual(boss.entries[0], { rank: 1, damage: 57358, username: 'vhi.exe', userId: '919978079445733426' });
});

test('parse kartu global boss', () => {
  const boss = bossDamage.parseBossCard(GLOBAL);
  assert.equal(boss.kind, 'global');
  assert.equal(boss.entries.length, 2);
  assert.equal(boss.entries[0].username, 'orekihoutarou4191');
});

test('abaikan pesan bukan Lucy/bukan boss', () => {
  assert.equal(bossDamage.parseBossCard({ author: { id: '1' }, components: [] }), null);
});

test('dedupe boss yang sama + pagination', () => {
  const os = require('node:os');
  const fs = require('node:fs');
  const path = require('node:path');
  const old = process.cwd();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'boss-'));
  process.chdir(tmp);
  try {
    const store = require('../src/utils/bossDamageStorage');
    const base = { kind: 'guild', guildId: 'g1', endedAt: 111, entries: [
      { userId: 'u1', username: 'a', damage: 100 },
      { userId: 'u2', username: 'b', damage: 50 },
    ] };
    store.saveBoss({ ...base, id: 'm1' });
    store.saveBoss({ ...base, id: 'm2' }); // boss sama, pesan beda
    const lb = store.leaderboard('g1', { page: 1, pageSize: 1 });
    assert.equal(lb.total, 2);
    assert.equal(lb.pages, 2);
    assert.equal(lb.rows.length, 1);
    assert.equal(lb.rows[0].userId, 'u1');
    assert.equal(lb.rows[0].damage, 100);
    assert.equal(store.leaderboard('g1', { page: 2, pageSize: 1 }).rows[0].userId, 'u2');
  } finally {
    process.chdir(old);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
