const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
let dir;
let sequence;
let scores;
let storage;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lucy-seq-'));
  process.chdir(dir);
  for (const key of Object.keys(require.cache)) {
    if (key.includes('sequence.js') || key.includes('sequenceStorage.js') || key.includes('/utils/storage.js')) delete require.cache[key];
  }
  sequence = require('../src/services/sequence');
  scores = require('../src/utils/sequenceStorage');
  storage = require('../src/utils/storage');
  storage.updateGuildSettings('g1', s => ({ ...s, prefix: 'd' }));
  sequence.setTimers({ memorize: 1, answer: 200 });
});

afterEach(() => {
  sequence.sessions.clear();
  process.chdir(ROOT);
  fs.rmSync(dir, { recursive: true, force: true });
});

function message(content, userId = 'u1', channelId = 'c1') {
  const sent = [];
  return {
    guildId: 'g1', channelId,
    author: { id: userId, username: 'U' + userId, bot: false },
    member: { displayName: 'U' + userId, permissions: { has: () => false } },
    content,
    sent,
    reply: async payload => {
      sent.push(payload);
      return { id: 'm1', edit: async p => { sent.push(p); } };
    },
  };
}

function button(session, index, userId = 'u1') {
  const updates = [];
  return {
    customId: `seq:${session.id}:${index}`,
    user: { id: userId, username: 'U' + userId },
    member: { displayName: 'U' + userId },
    updates,
    update: async payload => { updates.push(payload); },
    reply: async payload => { updates.push(payload); },
    deferUpdate: async () => {},
  };
}

async function waitMemorize() {
  await new Promise(resolve => setTimeout(resolve, 20));
}

describe('memory sequence', () => {
  it('sequenceForLevel menambah panjang', () => {
    assert.equal(sequence.sequenceForLevel(1).length, 3);
    assert.equal(sequence.sequenceForLevel(2).length, 4);
    assert.equal(sequence.sequenceForLevel(100).length, sequence.MAX_LENGTH);
  });

  it('solo naik level saat urutan benar', async () => {
    assert.equal(await sequence.handleMessage(message('d seq')), true);
    const session = [...sequence.sessions.values()][0];
    assert.ok(session);
    await waitMemorize();
    assert.equal(session.phase, 'answer');
    for (const index of [...session.sequence]) {
      await sequence.handleButton(button(session, index));
    }
    assert.equal(session.level, 2);
  });

  it('solo salah mengakhiri sesi dan menyimpan skor', async () => {
    await sequence.handleMessage(message('d seq'));
    const session = [...sequence.sessions.values()][0];
    await waitMemorize();
    const wrong = session.sequence[0] === 0 ? 1 : 0;
    await sequence.handleButton(button(session, wrong));
    assert.equal(session.phase, 'done');
    assert.equal(sequence.sessions.size, 0);
    const rows = scores.leaderboard('g1', 'solo');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].best_level, 1);
  });

  it('race: pemain pertama menyelesaikan urutan dapat poin', async () => {
    await sequence.handleMessage(message('d seq race', 'u1'));
    const session = [...sequence.sessions.values()][0];
    await waitMemorize();
    for (const index of [...session.sequence]) {
      await sequence.handleButton(button(session, index, 'u1'));
    }
    assert.equal(session.players.get('u1').points, 1);
    assert.equal(session.level, 2);
  });
});
