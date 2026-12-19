const { describe, it } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { PNG } = require('pngjs');

const ROOT = path.join(__dirname, '..');
const renderer = require(path.join(ROOT, 'src/chess/renderer'));
const { BOARD } = require(path.join(ROOT, 'src/chess/config'));

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const AFTER_E4_FEN = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';

function decode(buffer) {
  const png = PNG.sync.read(buffer);
  return png;
}

function pixel(png, x, y) {
  const index = (png.width * Math.round(y) + Math.round(x)) * 4;
  return { r: png.data[index], g: png.data[index + 1], b: png.data[index + 2], a: png.data[index + 3] };
}

function center(square, orientation = 'white') {
  const { x, y } = renderer.squareToXY(square, orientation);
  const cell = (BOARD.size - BOARD.margin * 2) / 8;
  return { x: x + cell / 2, y: y + cell / 2 };
}

function at(png, square, orientation) {
  const point = center(square, orientation);
  return pixel(png, point.x, point.y);
}

// Sudut kotak dipakai saat memeriksa highlight: bidak di tengah kotak menutupi
// warna overlay di titik tengah.
function corner(png, square, orientation) {
  const { x, y } = renderer.squareToXY(square, orientation);
  return pixel(png, x + 6, y + 6);
}

function brightness(color) {
  return (color.r + color.g + color.b) / 3;
}

describe('chess renderer', () => {
  it('menghasilkan PNG 640x640', () => {
    const buffer = renderer.renderBoard({ fen: START_FEN });
    assert.equal(buffer.subarray(1, 4).toString(), 'PNG');
    const png = decode(buffer);
    assert.equal(png.width, 640);
    assert.equal(png.height, 640);
  });

  it('menggambar bidak putih di bawah dan bidak hitam di atas', () => {
    const png = decode(renderer.renderBoard({ fen: START_FEN }));
    // e1 = raja putih (terang), e8 = raja hitam (gelap).
    assert.ok(brightness(at(png, 'e1')) > 150, 'raja putih harus terang');
    assert.ok(brightness(at(png, 'e8')) < 120, 'raja hitam harus gelap');
  });

  it('memperbarui papan setelah langkah berubah', () => {
    const start = decode(renderer.renderBoard({ fen: START_FEN }));
    const after = decode(renderer.renderBoard({ fen: AFTER_E4_FEN }));
    const e2Start = brightness(at(start, 'e2'));
    const e2After = brightness(at(after, 'e2'));
    const e4After = brightness(at(after, 'e4'));
    assert.notEqual(Math.round(e2Start), Math.round(e2After));
    assert.ok(e4After > 150, 'pion putih sekarang ada di e4');
  });

  it('membalik orientasi papan untuk pemain hitam', () => {
    const white = decode(renderer.renderBoard({ fen: START_FEN, orientation: 'white' }));
    const black = decode(renderer.renderBoard({ fen: START_FEN, orientation: 'black' }));
    // Titik fisik yang sama: a1 pada orientasi hitam = h8 pada orientasi putih.
    const point = center('a1', 'black');
    const inBlack = brightness(pixel(black, point.x, point.y));
    const inWhite = brightness(pixel(white, point.x, point.y));
    assert.ok(inBlack > 150, 'a1 (benteng putih) tampil terang pada orientasi hitam');
    assert.ok(inWhite < 120, 'kotak yang sama berisi h8 (benteng hitam) pada orientasi putih');
    assert.ok(brightness(at(black, 'a1', 'black')) > 150);
  });

  it('menyorot kotak raja yang sedang diskak', () => {
    const plain = decode(renderer.renderBoard({ fen: START_FEN }));
    const checked = decode(renderer.renderBoard({ fen: START_FEN, checkSquare: 'e1' }));
    const before = corner(plain, 'e1', 'white');
    const after = corner(checked, 'e1', 'white');
    assert.ok(after.r > before.r, 'highlight skak menambah komponen merah');
    assert.ok(after.r - after.g > before.r - before.g, 'kotak skak harus lebih merah dari kotak biasa');
  });

  it('menyorot langkah terakhir', () => {
    const plain = decode(renderer.renderBoard({ fen: AFTER_E4_FEN }));
    const highlighted = decode(renderer.renderBoard({ fen: AFTER_E4_FEN, lastMove: { from: 'e2', to: 'e4' } }));
    const plainPixel = at(plain, 'e2');
    const markedPixel = at(highlighted, 'e2');
    assert.notDeepEqual(plainPixel, markedPixel);
    assert.ok(markedPixel.r > plainPixel.r);
  });

  it('menggambar titik tujuan legal', () => {
    const plain = decode(renderer.renderBoard({ fen: START_FEN }));
    const withLegal = decode(renderer.renderBoard({ fen: START_FEN, legal: ['e3', 'e4'] }));
    assert.notDeepEqual(at(plain, 'e4'), at(withLegal, 'e4'));
  });
});
