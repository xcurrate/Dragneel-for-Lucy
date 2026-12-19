const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const manager = require(path.join(ROOT, 'src/chess/manager'));
const database = require(path.join(ROOT, 'src/chess/database'));
const ai = require(path.join(ROOT, 'src/chess/ai'));
const { CHALLENGE, TIME_CONTROL } = require(path.join(ROOT, 'src/chess/config'));

let tempDir;

function pvpGame({ white = '111', black = '222', color = 'white' } = {}) {
  const challenge = manager.createChallenge({ challengerId: white, opponentId: black, color, channelId: 'chan-1' });
  const { game } = manager.acceptChallenge(challenge.id, black, { channelId: 'chan-1' });
  return game;
}

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chess-manager-'));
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

describe('chess manager · challenge PvP', () => {
  it('membuat tantangan lalu memulai game dengan warna yang dipilih', () => {
    const challenge = manager.createChallenge({ challengerId: '111', opponentId: '222', color: 'black' });
    assert.equal(challenge.opponentId, '222');
    assert.equal(manager.getChallenge(challenge.id).id, challenge.id);

    const { game } = manager.acceptChallenge(challenge.id, '222', { channelId: 'chan-9' });
    assert.equal(game.mode, 'pvp');
    assert.equal(game.white_id, '222');
    assert.equal(game.black_id, '111');
    assert.equal(game.channel_id, 'chan-9');
    assert.equal(game.white_time, TIME_CONTROL.initialMs);
    assert.equal(game.black_time, TIME_CONTROL.initialMs);
    assert.equal(manager.getChallenge(challenge.id), null);
  });

  it('menolak tantangan ke diri sendiri dan pemain yang sedang bermain', () => {
    assert.throws(() => manager.createChallenge({ challengerId: '111', opponentId: '111' }), /dirimu sendiri/);
    pvpGame();
    assert.throws(() => manager.createChallenge({ challengerId: '111', opponentId: '333' }), /pertandingan aktif/);
    assert.throws(() => manager.createChallenge({ challengerId: '444', opponentId: '222' }), /pertandingan aktif/);
  });

  it('hanya pemain yang ditantang yang bisa menerima atau menolak', () => {
    const challenge = manager.createChallenge({ challengerId: '111', opponentId: '222' });
    assert.throws(() => manager.acceptChallenge(challenge.id, '111'), /Hanya pemain yang ditantang/);
    assert.throws(() => manager.declineChallenge(challenge.id, '111'), /Hanya pemain yang ditantang/);
    manager.declineChallenge(challenge.id, '222');
    assert.equal(manager.getChallenge(challenge.id), null);
    assert.throws(() => manager.acceptChallenge(challenge.id, '222'), /kedaluwarsa atau tidak ditemukan/);
  });

  it('tantangan kedaluwarsa setelah TTL', () => {
    const challenge = manager.createChallenge({ challengerId: '111', opponentId: '222', now: Date.now() - CHALLENGE.ttlMs - 5 });
    assert.equal(manager.getChallenge(challenge.id), null);
    assert.equal(manager.listChallenges().length, 0);
  });
});

describe('chess manager · langkah', () => {
  it('memindahkan giliran dan menyimpan langkah ke database', async () => {
    const game = pvpGame();
    const first = await manager.makeMove(game.game_id, '111', 'e2e4');
    assert.equal(first.move.san, 'e4');
    assert.equal(first.finished, false);
    assert.equal(first.game.turn_started_at > 0, true);

    const stored = database.getGame(game.game_id);
    assert.equal(manager.parseMoves(stored.moves).length, 1);
    assert.equal(manager.parseMoves(stored.moves)[0].san, 'e4');
    assert.notEqual(stored.fen, game.fen);
  });

  it('menerima notasi bidak tanpa kotak asal', async () => {
    const game = pvpGame();
    const pertama = await manager.makeMove(game.game_id, '111', 'e4');
    assert.equal(pertama.move.san, 'e4');
    const kedua = await manager.makeMove(game.game_id, '222', 'e5');
    assert.equal(kedua.move.san, 'e5');
    const ketiga = await manager.makeMove(game.game_id, '111', 'Nf3');
    assert.equal(ketiga.move.san, 'Nf3');
    const keempat = await manager.makeMove(game.game_id, '222', 'Nc6');
    assert.equal(keempat.move.san, 'Nc6');
  });

  it('menolak notasi bidak yang ambigu atau tidak legal', async () => {
    const game = pvpGame();
    await assert.rejects(() => manager.makeMove(game.game_id, '111', 'Qf5'), /tidak ada langkah legal/i);
    assert.equal(manager.parseMoves(database.getGame(game.game_id).moves).length, 0);
  });

  it('menolak langkah ilegal, langkah di luar giliran, dan bukan pemain', async () => {
    const game = pvpGame();
    await assert.rejects(() => manager.makeMove(game.game_id, '111', 'e2e5'), /tidak legal/i);
    await assert.rejects(() => manager.makeMove(game.game_id, '222', 'e7e5'), /giliran Putih/i);
    await assert.rejects(() => manager.makeMove(game.game_id, '999', 'e2e4'), /bukan pemain/i);
    await assert.rejects(() => manager.makeMove(game.game_id, '111', 'xx'), /Format langkah/i);
    assert.equal(manager.parseMoves(database.getGame(game.game_id).moves).length, 0);
  });

  it('menyerialkan langkah bersamaan sehingga hanya satu yang masuk', async () => {
    const game = pvpGame();
    const results = await Promise.allSettled([
      manager.makeMove(game.game_id, '111', 'e2e4'),
      manager.makeMove(game.game_id, '111', 'd2d4'),
    ]);
    const fulfilled = results.filter(result => result.status === 'fulfilled');
    assert.equal(fulfilled.length, 1);
    assert.equal(manager.parseMoves(database.getGame(game.game_id).moves).length, 1);
  });

  it('menutup game saat skakmat dan memberi rating hanya sekali', async () => {
    const game = pvpGame();
    await manager.makeMove(game.game_id, '111', 'f2f3');
    await manager.makeMove(game.game_id, '222', 'e7e5');
    await manager.makeMove(game.game_id, '111', 'g2g4');
    const mate = await manager.makeMove(game.game_id, '222', 'd8h4');

    assert.equal(mate.finished, true);
    assert.equal(mate.game.status, 'finished');
    assert.equal(mate.game.result, 'black');
    assert.equal(mate.game.termination_reason, 'checkmate');

    const white = database.getPlayer('111');
    const black = database.getPlayer('222');
    assert.equal(white.elo, 1184);
    assert.equal(black.elo, 1216);
    assert.equal(black.wins, 1);
    assert.equal(white.losses, 1);

    // Hasil kedua untuk game yang sama harus ditolak, bukan menambah rating.
    const duplicate = database.finishGame(game.game_id, {
      result: 'white', reason: 'resign', whiteTime: 1, blackTime: 1, ratings: require(path.join(ROOT, 'src/chess/ranking')).ratingUpdates,
    });
    assert.equal(duplicate.applied, false);
    assert.equal(database.getPlayer('222').elo, 1216);
    assert.equal(database.getPlayer('222').wins, 1);
  });
});

describe('chess manager · akhir pertandingan', () => {
  it('resign memberi kemenangan ke lawan', async () => {
    const game = pvpGame();
    const done = await manager.resign(game.game_id, '222');
    assert.equal(done.applied, true);
    assert.equal(done.game.result, 'white');
    assert.equal(done.game.termination_reason, 'resign');
    await assert.rejects(() => manager.resign(game.game_id, '222'), /sudah selesai/);
  });

  it('draw disepakati dua pemain dan tidak mengubah Elo pemain sama kuat', async () => {
    const game = pvpGame();
    const offered = await manager.offerDraw(game.game_id, '111');
    assert.equal(offered.draw_offer_by, '111');
    await assert.rejects(() => manager.acceptDraw(game.game_id, '111'), /tawaran drawmu sendiri/);

    const done = await manager.acceptDraw(game.game_id, '222');
    assert.equal(done.game.result, 'draw');
    assert.equal(done.game.termination_reason, 'agreement');
    assert.equal(database.getPlayer('111').elo, 1200);
    assert.equal(database.getPlayer('222').elo, 1200);
    assert.equal(database.getPlayer('111').draws, 1);
  });

  it('draw bisa ditolak dan tawaran dibersihkan', async () => {
    const game = pvpGame();
    await manager.offerDraw(game.game_id, '111');
    const cleared = await manager.declineDraw(game.game_id, '222');
    assert.equal(cleared.draw_offer_by, null);
    assert.equal(cleared.status, 'active');
  });

  it('timeout menyelesaikan game untuk lawan', async () => {
    const game = pvpGame();
    const started = Date.now() - 60_000;
    database.updateGame(game.game_id, { white_time: 1000, turn_started_at: started });

    const finished = await manager.tick(started + 60_000);
    assert.equal(finished.length, 1);
    assert.equal(finished[0].game.result, 'black');
    assert.equal(finished[0].game.termination_reason, 'timeout');
    assert.equal(database.getGame(game.game_id).white_time, 0);
    assert.equal(database.getPlayer('222').wins, 1);
  });

  it('timeout dengan materi tidak cukup menghasilkan draw', async () => {
    const game = pvpGame();
    const started = Date.now() - 60_000;
    database.updateGame(game.game_id, {
      fen: '8/8/8/8/8/8/8/K6k w - - 0 1',
      white_time: 1000,
      turn_started_at: started,
    });
    const finished = await manager.tick(started + 60_000);
    assert.equal(finished.length, 1);
    assert.equal(finished[0].game.result, 'draw');
    assert.equal(finished[0].game.termination_reason, 'timeout-insufficient');
  });

  it('tick mengabaikan game yang masih punya waktu', async () => {
    const game = pvpGame();
    const finished = await manager.tick();
    assert.equal(finished.length, 0);
    assert.equal(database.getGame(game.game_id).status, 'active');
  });

  it('memulihkan game aktif setelah restart dan menyelesaikan yang sudah timeout', async () => {
    const alive = pvpGame({ white: '111', black: '222' });
    const stale = pvpGame({ white: '333', black: '444' });
    database.updateGame(stale.game_id, { white_time: 500, turn_started_at: Date.now() - 10_000 });

    const recovered = await manager.recover();
    assert.equal(recovered.length, 2);
    assert.equal(database.getGame(alive.game_id).status, 'active');
    assert.equal(database.getGame(stale.game_id).status, 'finished');
    assert.equal(database.getGame(stale.game_id).result, 'black');
  });

  it('menjaga satu game aktif per pemain juga di level database', () => {
    const game = pvpGame();
    assert.throws(() => database.createGame({
      game_id: 'f'.repeat(16), mode: 'pvp', white_id: '111', black_id: '999',
      fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', moves: '[]',
      white_time: TIME_CONTROL.initialMs, black_time: TIME_CONTROL.initialMs,
      turn_started_at: Date.now(), status: 'active', created_at: Date.now(),
    }), /pertandingan aktif/);
    assert.equal(database.listActiveGames().length, 1);
    assert.equal(database.getGame(game.game_id).status, 'active');
  });

  it('memberi notifikasi saat game selesai', async () => {
    const seen = [];
    manager.setNotifier(async payload => { seen.push(payload); });
    const game = pvpGame();
    await manager.resign(game.game_id, '111');
    assert.equal(seen.length, 1);
    assert.equal(seen[0].game.result, 'black');
  });
});

describe('chess manager · PvE', () => {
  it('membuat game PvE melawan Stockfish tanpa menyentuh Elo', async () => {
    const game = manager.createPve({ userId: '555', difficulty: 'easy', color: 'white' });
    assert.equal(game.mode, 'pve');
    assert.equal(game.white_id, '555');
    assert.equal(game.black_id, manager.AI_ID);
    assert.equal(game.difficulty, 'easy');

    await manager.makeMove(game.game_id, '555', 'e2e4');
    const done = await manager.resign(game.game_id, '555');
    assert.equal(done.game.result, 'black');
    assert.equal(database.getPlayer('555'), null);
    assert.deepEqual(database.leaderboard(10), []);
  });

  it('dua pemain berbeda boleh menjalankan PvE bersamaan meski lawannya sama-sama Stockfish', () => {
    manager.createPve({ userId: '601', difficulty: 'easy' });
    const second = manager.createPve({ userId: '602', difficulty: 'easy' });
    assert.equal(second.mode, 'pve');
    assert.equal(database.listActiveGames().length, 2);
  });

  it('menolak kesulitan yang tidak dikenal dan game kedua saat masih aktif', () => {
    assert.throws(() => manager.createPve({ userId: '556', difficulty: 'impossible' }), /kesulitan/);
    manager.createPve({ userId: '557', difficulty: 'easy' });
    assert.throws(() => manager.createPve({ userId: '557', difficulty: 'hard' }), /pertandingan aktif/);
  });

  it('menjalankan langkah Stockfish yang legal', async t => {
    if (!ai.isAvailable()) return t.skip('Stockfish tidak tersedia di mesin ini');
    const game = manager.createPve({ userId: '558', difficulty: 'easy', color: 'black' });
    // AI memegang putih, jadi langkah pertama langsung dijalankan AI.
    const turn = await manager.playAiTurn(game.game_id);
    assert.equal(turn.skipped, undefined);
    assert.equal(turn.finished, false);
    const stored = database.getGame(game.game_id);
    const moves = manager.parseMoves(stored.moves);
    assert.equal(moves.length, 1);
    assert.equal(stored.turn_started_at > 0, true);
  });
});
