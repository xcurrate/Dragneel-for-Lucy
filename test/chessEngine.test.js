const { describe, it } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const engine = require(path.join(ROOT, 'src/chess/engine'));
const utils = require(path.join(ROOT, 'src/chess/utils'));

function play(game, moves) {
  for (const [from, to, promotion] of moves) {
    const result = engine.applyMove(game, { from, to, promotion });
    assert.equal(result.ok, true, 'langkah ' + from + to + ' harus legal');
  }
  return game;
}

describe('chess engine', () => {
  it('menerima langkah legal dan menolak yang ilegal', () => {
    const game = engine.create();
    assert.equal(game.moves().length, 20);
    assert.equal(engine.turnSide(game), 'white');

    const ok = engine.applyMove(game, { from: 'e2', to: 'e4' });
    assert.equal(ok.ok, true);
    assert.equal(ok.move.san, 'e4');
    assert.equal(engine.turnSide(game), 'black');

    const illegal = engine.applyMove(game, { from: 'e2', to: 'e5' });
    assert.equal(illegal.ok, false);
    assert.match(illegal.error, /tidak legal/i);
  });

  it('mendeteksi skakmat (fool\'s mate)', () => {
    const game = engine.create();
    play(game, [['f2', 'f3'], ['e7', 'e5'], ['g2', 'g4'], ['d8', 'h4']]);
    const outcome = engine.outcome(game);
    assert.equal(outcome.over, true);
    assert.equal(outcome.result, 'black');
    assert.equal(outcome.reason, 'checkmate');
    assert.equal(engine.inCheck(game), true);
  });

  it('mendeteksi stalemate', () => {
    const game = engine.create('k7/8/1Q6/8/8/8/8/7K b - - 0 1');
    const outcome = engine.outcome(game);
    assert.equal(outcome.over, true);
    assert.equal(outcome.result, 'draw');
    assert.equal(outcome.reason, 'stalemate');
  });

  it('mendukung castling', () => {
    const game = engine.create('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
    const result = engine.applyMove(game, { from: 'e1', to: 'g1' });
    assert.equal(result.ok, true);
    assert.equal(result.move.san, 'O-O');
    assert.match(result.move.flags, /k/);
  });

  it('mendukung en passant', () => {
    const game = engine.create();
    play(game, [['e2', 'e4'], ['a7', 'a6'], ['e4', 'e5'], ['d7', 'd5']]);
    const result = engine.applyMove(game, { from: 'e5', to: 'd6' });
    assert.equal(result.ok, true);
    assert.equal(result.move.san, 'exd6');
    assert.equal(result.move.flags.includes('e'), true);
    assert.equal(game.get('d5'), undefined);
  });

  it('mendukung promosi pion dengan pilihan bidak', () => {
    const game = engine.create('8/P7/8/8/8/8/8/K6k w - - 0 1');
    const result = engine.applyMove(game, { from: 'a7', to: 'a8', promotion: 'q' });
    assert.equal(result.ok, true);
    assert.equal(result.move.promotion, 'q');
    assert.match(result.move.san, /^a8=Q/);
  });

  it('mendeteksi draw karena materi tidak cukup', () => {
    const game = engine.create('8/8/8/8/8/8/8/K6k w - - 0 1');
    const outcome = engine.outcome(game);
    assert.equal(outcome.over, true);
    assert.equal(outcome.reason, 'insufficient');
  });

  it('mendeteksi pengulangan tiga kali', () => {
    const game = engine.create();
    play(game, [
      ['g1', 'f3'], ['g8', 'f6'], ['f3', 'g1'], ['f6', 'g8'],
      ['g1', 'f3'], ['g8', 'f6'], ['f3', 'g1'], ['f6', 'g8'],
    ]);
    const outcome = engine.outcome(game);
    assert.equal(outcome.over, true);
    assert.equal(outcome.result, 'draw');
    assert.equal(outcome.reason, 'threefold');
  });

  it('mendeteksi aturan 50 langkah', () => {
    const game = engine.create('r6k/8/8/8/8/8/8/4K2R w - - 99 80');
    const result = engine.applyMove(game, { from: 'h1', to: 'h2' });
    assert.equal(result.ok, true);
    const outcome = engine.outcome(game);
    assert.equal(outcome.over, true);
    assert.equal(outcome.reason, 'fifty-move');
  });

  it('membangun ulang posisi dari daftar langkah', () => {
    const game = engine.create();
    play(game, [['e2', 'e4'], ['e7', 'e5'], ['g1', 'f3']]);
    const moves = game.history({ verbose: true }).map(engine.record);
    const rebuilt = engine.restore(moves);
    assert.equal(rebuilt.fen(), game.fen());
    assert.equal(rebuilt.history().length, 3);
    assert.equal(engine.restore([{ f: 'e2', t: 'e5', p: null }]), null);
  });

  it('menghitung tujuan legal hanya untuk bidak yang bergerak', () => {
    const game = engine.create();
    assert.deepEqual(engine.legalTargets(game, 'e2').sort(), ['e3', 'e4']);
    assert.deepEqual(engine.legalTargets(game, 'e7'), []);
    assert.deepEqual(engine.legalTargets(game, 'zz'), []);
  });

  it('menemukan kotak raja untuk highlight skak', () => {
    const game = engine.create('8/8/8/8/8/8/8/K6k w - - 0 1');
    assert.equal(engine.kingSquare(game, 'white'), 'a1');
    assert.equal(engine.kingSquare(game, 'black'), 'h1');
  });
});

describe('chess utils', () => {
  it('memformat sisa waktu sebagai mm:ss', () => {
    assert.equal(utils.formatClock(600000), '10:00');
    assert.equal(utils.formatClock(59000), '00:59');
    assert.equal(utils.formatClock(999), '00:01');
    assert.equal(utils.formatClock(0), '00:00');
    assert.equal(utils.formatClock(-500), '00:00');
  });

  it('mem-parsing input koordinat langkah', () => {
    assert.deepEqual(utils.parseMoveInput('e2e4'), { ok: true, from: 'e2', to: 'e4', promotion: null });
    assert.deepEqual(utils.parseMoveInput(' E7E8Q '), { ok: true, from: 'e7', to: 'e8', promotion: 'q' });
    assert.equal(utils.parseMoveInput('e2').ok, false);
    assert.equal(utils.parseMoveInput('e2e2').ok, false);
    assert.equal(utils.parseMoveInput('e2e9').ok, false);
    assert.equal(utils.parseMoveInput('').ok, false);
  });

  it('mengubah notasi bidak jadi kotak asal dan tujuan', () => {
    const resolve = (fen, value) => utils.resolveMoveInput(engine.create(fen), value);
    const awal = undefined;

    assert.deepEqual(resolve(awal, 'e4'), { ok: true, from: 'e2', to: 'e4', promotion: null });
    assert.deepEqual(resolve(awal, 'Nf3'), { ok: true, from: 'g1', to: 'f3', promotion: null });
    assert.deepEqual(resolve(awal, 'nf3'), { ok: true, from: 'g1', to: 'f3', promotion: null });
    assert.deepEqual(resolve(awal, 'e2e4'), { ok: true, from: 'e2', to: 'e4', promotion: null }, 'koordinat tetap jalan');

    const ratu = 'rnbqkbnr/pppp1ppp/8/4p3/8/3Q4/PPPP1PPP/RNB1KBNR w KQkq - 0 3';
    assert.deepEqual(resolve(ratu, 'Qf5'), { ok: true, from: 'd3', to: 'f5', promotion: null });
    assert.equal(resolve(ratu, 'Qf5+').ok, true, 'penanda skak diabaikan');
    assert.equal(resolve(ratu, 'Qxf5').ok, false, 'tanda tangkap tanpa bidak lawan ditolak');

    const rokade = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
    assert.deepEqual(resolve(rokade, 'O-O'), { ok: true, from: 'e1', to: 'g1', promotion: null });
    assert.deepEqual(resolve(rokade, '0-0-0'), { ok: true, from: 'e1', to: 'c1', promotion: null });

    const promosi = '8/P7/8/8/8/8/8/K6k w - - 0 1';
    assert.deepEqual(resolve(promosi, 'a8=Q'), { ok: true, from: 'a7', to: 'a8', promotion: 'q' });
    assert.deepEqual(resolve(promosi, 'a8=N'), { ok: true, from: 'a7', to: 'a8', promotion: 'n' });
    assert.deepEqual(resolve(promosi, 'a8'), { ok: true, from: 'a7', to: 'a8', promotion: 'q' }, 'promosi tanpa huruf = ratu');

    const duaKuda = '4k3/8/8/8/8/8/8/1N1NK3 w - - 0 1';
    assert.match(resolve(duaKuda, 'Nc3').error, /ambigu/i);
    assert.deepEqual(resolve(duaKuda, 'Nbc3'), { ok: true, from: 'b1', to: 'c3', promotion: null });

    assert.match(resolve(awal, 'Qf5').error, /tidak ada langkah legal/i);
    assert.match(resolve(awal, 'xx').error, /Format langkah/i);
  });

  it('menentukan sisi pemain dan lawannya', () => {
    const game = { white_id: '1', black_id: '2' };
    assert.equal(utils.sideOf(game, '1'), 'white');
    assert.equal(utils.sideOf(game, '2'), 'black');
    assert.equal(utils.sideOf(game, '3'), null);
    assert.equal(utils.opposite('white'), 'black');
    assert.equal(utils.userIdOf(game, 'black'), '2');
  });
});
