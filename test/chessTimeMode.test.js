const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const manager = require(path.join(ROOT, 'src/chess/manager'));
const database = require(path.join(ROOT, 'src/chess/database'));
const components = require(path.join(ROOT, 'src/chess/components'));
const timer = require(path.join(ROOT, 'src/chess/timer'));
const { TIME_CONTROL, resolveTimeMode } = require(path.join(ROOT, 'src/chess/config'));

let tempDir;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chess-time-'));
  process.chdir(tempDir);
  database.close();
  manager.pruneChallenges(Number.MAX_SAFE_INTEGER);
  manager.setNotifier(null);
});

afterEach(() => {
  database.close();
  manager.pruneChallenges(Number.MAX_SAFE_INTEGER);
  manager.setNotifier(null);
  process.chdir(ROOT);
  fs.rmSync(tempDir, { recursive: true, force: true });
});

function pvpGame({ color = 'white', timeMode } = {}) {
  const challenge = manager.createChallenge({
    challengerId: '111', opponentId: '222', color, timeMode, channelId: 'chan-1',
  });
  const { game } = manager.acceptChallenge(challenge.id, '222', { channelId: 'chan-1' });
  return game;
}

describe('mode waktu · parsing', () => {
  it('mengenali kata kunci tanpa batas dan blitz', () => {
    for (const word of ['bebas', 'unlimited', 'tanpa-batas', 'inf', '∞', 'santai']) {
      assert.equal(resolveTimeMode(word), 'unlimited', word + ' harus dianggap tanpa batas');
    }
    for (const word of ['blitz', '10+0', 'cepat']) {
      assert.equal(resolveTimeMode(word), 'blitz', word + ' harus dianggap 10+0');
    }
    assert.equal(resolveTimeMode('entah'), null);
  });
});

describe('mode waktu · pertandingan', () => {
  it('default tetap 10+0', () => {
    const game = pvpGame();
    assert.equal(game.time_mode, 'blitz');
    assert.equal(game.white_time, TIME_CONTROL.initialMs);
    assert.ok(timer.clocks(game).white > TIME_CONTROL.initialMs - 1000, 'jam berjalan dari 10 menit');
  });

  it('mode tanpa batas menyimpan 0 dan tidak pernah timeout', () => {
    const game = pvpGame({ timeMode: 'unlimited' });
    assert.equal(game.time_mode, 'unlimited');
    assert.equal(game.white_time, 0);
    assert.equal(game.black_time, 0);

    const clocks = timer.clocks(game);
    assert.equal(clocks.white, null);
    assert.equal(clocks.black, null);
    assert.equal(timer.remaining(game, 'white'), null);

    database.updateGame(game.game_id, { turn_started_at: Date.now() - 60 * 60 * 1000 });
    const stale = database.getGame(game.game_id);
    assert.equal(timer.isExpired(stale), false, 'tanpa jam tidak boleh ada timeout');
  });

  it('tick tidak menyelesaikan game tanpa batas walau sudah lama', async () => {
    const game = pvpGame({ timeMode: 'unlimited' });
    database.updateGame(game.game_id, { turn_started_at: Date.now() - 24 * 60 * 60 * 1000 });

    const finished = [];
    manager.setNotifier(async payload => { finished.push(payload); });
    await manager.tick({ now: Date.now() });

    assert.equal(finished.length, 0);
    assert.equal(database.getGame(game.game_id).status, 'active');
  });

  it('langkah pada mode tanpa batas tidak menyentuh jam', async () => {
    const game = pvpGame({ timeMode: 'unlimited' });
    const moved = await manager.makeMove(game.game_id, '111', 'e2e4');
    assert.equal(moved.game.white_time, 0);
    assert.equal(moved.game.black_time, 0);
    assert.equal(timer.clocks(moved.game).white, null);
  });

  it('mode blitz tetap timeout seperti biasa', async () => {
    const game = pvpGame();
    database.updateGame(game.game_id, { white_time: 10, turn_started_at: Date.now() - 5000 });
    const done = await manager.timeout(game.game_id);
    assert.equal(done.game.status, 'finished');
    assert.equal(done.game.termination_reason, 'timeout');
  });

  it('PvE juga bisa tanpa batas', () => {
    const game = manager.createPve({ userId: '111', difficulty: 'easy', color: 'white', timeMode: 'unlimited' });
    assert.equal(game.time_mode, 'unlimited');
    assert.equal(timer.isUnlimited(game), true);
  });

  it('menolak mode waktu yang tidak dikenal', () => {
    assert.throws(
      () => manager.createChallenge({ challengerId: '111', opponentId: '222', timeMode: 'kilat-sekali' }),
      /Mode waktu tidak dikenal/,
    );
    assert.throws(
      () => manager.createPve({ userId: '111', timeMode: 'entah' }),
      /Mode waktu tidak dikenal/,
    );
  });

  it('tantangan membawa mode waktu sampai game dimulai', () => {
    const challenge = manager.createChallenge({ challengerId: '111', opponentId: '222', timeMode: 'bebas' });
    assert.equal(challenge.timeMode, 'unlimited');
    const { game } = manager.acceptChallenge(challenge.id, '222');
    assert.equal(game.time_mode, 'unlimited');
  });
});

describe('mode waktu · tampilan', () => {
  it('jam tanpa batas tampil sebagai ∞', () => {
    const game = pvpGame({ timeMode: 'unlimited' });
    const embed = components.gameEmbed(game).data;
    const clocks = embed.fields.filter(field => field.name.includes('·'));
    assert.ok(clocks.some(field => field.name.includes('∞')), 'field jam harus memakai ∞');
    assert.equal(embed.footer.text.includes('Tanpa batas'), true);
  });

  it('jam 10+0 tetap memakai format mm:ss', () => {
    const game = pvpGame();
    const embed = components.gameEmbed(game).data;
    assert.ok(embed.fields.some(field => field.name.includes('10:00')));
    assert.equal(embed.footer.text.includes('10+0'), true);
  });

  it('embed tantangan menyebut mode waktunya', () => {
    const challenge = manager.createChallenge({ challengerId: '111', opponentId: '222', timeMode: 'unlimited' });
    assert.match(components.challengeEmbed(challenge).data.description, /Tanpa batas/);
    const blitz = manager.createChallenge({ challengerId: '333', opponentId: '444' });
    assert.match(components.challengeEmbed(blitz).data.description, /10\+0/);
  });
});
