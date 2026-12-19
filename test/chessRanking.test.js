const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const ranking = require(path.join(ROOT, 'src/chess/ranking'));
const database = require(path.join(ROOT, 'src/chess/database'));
const { ELO } = require(path.join(ROOT, 'src/chess/config'));

let tempDir;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chess-ranking-'));
  process.chdir(tempDir);
  database.close();
});

afterEach(() => {
  database.close();
  process.chdir(ROOT);
  fs.rmSync(tempDir, { recursive: true, force: true });
});

function setPlayer(userId, { elo, wins = 0, losses = 0, draws = 0, games = 0 }) {
  database.ensurePlayer(userId);
  database.getDb().prepare('UPDATE chess_players SET elo = ?, wins = ?, losses = ?, draws = ?, games = ? WHERE user_id = ?')
    .run(elo, wins, losses, draws, games, userId);
}

describe('chess ranking · rumus Elo', () => {
  it('menghitung skor harapan', () => {
    assert.equal(ranking.expectedScore(1200, 1200), 0.5);
    assert.ok(ranking.expectedScore(1600, 1200) > 0.9);
    assert.ok(ranking.expectedScore(1200, 1600) < 0.1);
  });

  it('menambah dan mengurangi Elo sesuai hasil', () => {
    const white = { user_id: '1', elo: 1200 };
    const black = { user_id: '2', elo: 1200 };

    const whiteWin = ranking.ratingUpdates({ white, black, result: 'white' });
    assert.equal(whiteWin[0].elo, 1216);
    assert.equal(whiteWin[0].win, true);
    assert.equal(whiteWin[1].elo, 1184);
    assert.equal(whiteWin[1].loss, true);

    const blackWin = ranking.ratingUpdates({ white, black, result: 'black' });
    assert.equal(blackWin[0].elo, 1184);
    assert.equal(blackWin[1].elo, 1216);

    const draw = ranking.ratingUpdates({ white, black, result: 'draw' });
    assert.equal(draw[0].elo, 1200);
    assert.equal(draw[0].draw, true);
    assert.equal(draw[1].elo, 1200);
  });

  it('pemain berperingkat lebih tinggi mendapat poin lebih sedikit saat menang', () => {
    const strong = { user_id: '1', elo: 1600 };
    const weak = { user_id: '2', elo: 1200 };
    const updates = ranking.ratingUpdates({ white: strong, black: weak, result: 'white' });
    assert.ok(updates[0].elo - 1600 < 8, 'kenaikan pemain kuat harus kecil');
    assert.ok(updates[1].elo - 1200 > -8, 'penurunan pemain lemah juga kecil karena memang diunggulkan');
  });

  it('pemain berperingkat lebih rendah mendapat poin besar saat menang', () => {
    const weak = { user_id: '1', elo: 1200 };
    const strong = { user_id: '2', elo: 1600 };
    const updates = ranking.ratingUpdates({ white: weak, black: strong, result: 'white' });
    assert.ok(updates[0].elo - 1200 > 24);
    assert.ok(updates[1].elo - 1600 < -7);
  });

  it('memakai K-factor dan Elo awal dari konfigurasi', () => {
    assert.equal(ELO.initial, 1200);
    assert.equal(ELO.kFactor, 32);
    assert.equal(ranking.newElo(1200, 1200, 1), 1216);
    assert.equal(ranking.newElo(1200, 1200, 0), 1184);
    assert.equal(ranking.newElo(100, 2000, 0), 100, 'Elo tidak boleh turun di bawah 100');
  });
});

describe('chess ranking · leaderboard dan profil', () => {
  it('mengurutkan Elo, lalu kemenangan, lalu jumlah game', () => {
    setPlayer('a', { elo: 1300, wins: 5, losses: 1, draws: 0, games: 6 });
    setPlayer('b', { elo: 1400, wins: 2, losses: 3, draws: 1, games: 6 });
    setPlayer('c', { elo: 1300, wins: 7, losses: 2, draws: 0, games: 9 });
    setPlayer('d', { elo: 1300, wins: 5, losses: 0, draws: 0, games: 5 });
    setPlayer('e', { elo: 1200, wins: 0, losses: 0, draws: 0, games: 0 });

    const rows = ranking.leaderboard(10);
    assert.deepEqual(rows.map(row => row.user_id), ['b', 'c', 'a', 'd']);
    assert.equal(rows[0].rank, 1);
    assert.equal(rows[1].winRate, '77.8%');
    assert.equal(rows.some(row => row.user_id === 'e'), false, 'pemain tanpa game tidak masuk leaderboard');
  });

  it('membaca hasil pertandingan terakhir dari sudut pandang pemain', () => {
    const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    let seq = 0;
    const finished = (result, whiteId, blackId) => {
      seq += 1;
      const id = 'game-' + seq;
      database.createGame({
        game_id: id,
        mode: 'pvp',
        white_id: whiteId,
        black_id: blackId,
        fen: START,
        white_time: 600000,
        black_time: 600000,
        turn_started_at: Date.now(),
        created_at: 1000 + seq,
      });
      database.finishGame(id, { result, reason: 'checkmate', whiteTime: 600000, blackTime: 600000 });
      return id;
    };

    finished('white', 'a', 'b'); // a menang
    finished('black', 'a', 'b'); // a kalah
    finished('draw', 'b', 'a'); // seri, a di sisi hitam
    finished('black', 'b', 'a'); // a menang sebagai hitam

    const id = 'game-aktif';
    database.createGame({
      game_id: id,
      mode: 'pvp',
      white_id: 'a',
      black_id: 'b',
      fen: START,
      white_time: 600000,
      black_time: 600000,
      turn_started_at: Date.now(),
      created_at: 2000,
    });

    assert.deepEqual(ranking.recentResults('a'), ['win', 'draw', 'loss', 'win']);
    assert.deepEqual(ranking.recentResults('b'), ['loss', 'draw', 'win', 'loss']);
  });

  it('menghitung peringkat dan profil pemain', () => {
    setPlayer('a', { elo: 1300, wins: 1, losses: 1, draws: 0, games: 2 });
    setPlayer('b', { elo: 1400, wins: 3, losses: 0, draws: 0, games: 3 });

    const profile = ranking.profile('a');
    assert.equal(profile.elo, 1300);
    assert.equal(profile.rank, 2);
    assert.equal(profile.winRate, '50.0%');
    assert.equal(profile.pveGames, 0);

    const fresh = ranking.profile('belum-pernah-main');
    assert.equal(fresh.elo, 1200);
    assert.equal(fresh.games, 0);
    assert.equal(fresh.rank, null);
  });
});
