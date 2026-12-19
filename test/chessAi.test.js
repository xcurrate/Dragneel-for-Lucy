const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { Chess } = require('chess.js');

const ROOT = path.join(__dirname, '..');
const ai = require(path.join(ROOT, 'src/chess/ai'));
const { DIFFICULTIES } = require(path.join(ROOT, 'src/chess/config'));

const originalPath = process.env.STOCKFISH_PATH;
const available = ai.isAvailable();

after(() => {
  if (originalPath === undefined) delete process.env.STOCKFISH_PATH;
  else process.env.STOCKFISH_PATH = originalPath;
});

describe('chess ai · konfigurasi', () => {
  it('mengubah langkah UCI menjadi koordinat', () => {
    assert.deepEqual(ai.uciToInput('e2e4'), { from: 'e2', to: 'e4', promotion: null });
    assert.deepEqual(ai.uciToInput('e7e8q'), { from: 'e7', to: 'e8', promotion: 'q' });
    assert.equal(ai.uciToInput('(none)'), null);
    assert.equal(ai.uciToInput(''), null);
  });

  it('memberi pesan jelas bila STOCKFISH_PATH salah', async () => {
    const previous = process.env.STOCKFISH_PATH;
    process.env.STOCKFISH_PATH = '/tmp/tidak-ada-stockfish';
    try {
      assert.equal(ai.isAvailable(), false);
      await assert.rejects(() => ai.bestMove('8/8/8/8/8/8/8/K6k w - - 0 1', 'easy'), /STOCKFISH_PATH/);
    } finally {
      if (previous === undefined) delete process.env.STOCKFISH_PATH;
      else process.env.STOCKFISH_PATH = previous;
    }
  });

  it('memetakan tingkat kesulitan ke skill Stockfish', () => {
    assert.equal(DIFFICULTIES.easy.skill, 2);
    assert.equal(DIFFICULTIES.medium.skill, 8);
    assert.equal(DIFFICULTIES.hard.skill, 15);
  });
});

describe('chess ai · Stockfish', () => {
  it('menghasilkan langkah legal untuk semua tingkat kesulitan', async t => {
    if (!available) return t.skip('Stockfish tidak tersedia di mesin ini');
    const fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3';
    for (const difficulty of Object.keys(DIFFICULTIES)) {
      const move = await ai.bestMove(fen, difficulty);
      const game = new Chess(fen);
      const applied = game.move({ from: move.from, to: move.to, promotion: move.promotion || undefined });
      assert.equal(applied.san.length > 0, true, difficulty);
    }
  });

  it('menolak posisi yang sudah selesai', async t => {
    if (!available) return t.skip('Stockfish tidak tersedia di mesin ini');
    const checkmate = 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3';
    await assert.rejects(() => ai.bestMove(checkmate, 'easy'), /langkah legal/i);
  });
});
