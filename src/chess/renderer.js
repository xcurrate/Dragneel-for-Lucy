// Renderer papan catur ke PNG dengan @napi-rs/canvas.
//
// Posisi selalu dibaca dari FEN (chess.js), bukan dari gambar statis. Papan
// 640x640, koordinat a-h/1-8, highlight langkah terakhir, kotak raja yang sedang
// diskak, dan titik tujuan legal. Orientasi bisa dibalik untuk pemain hitam.

const fs = require('node:fs');
const { createCanvas, GlobalFonts } = require('@napi-rs/canvas');
const { BOARD } = require('./config');

const GLYPH = {
  k: '\u265A',
  q: '\u265B',
  r: '\u265C',
  b: '\u265D',
  n: '\u265E',
  p: '\u265F',
};

let glyphFontReady = null;

// Glyph catur (U+2654-U+265F) hanya ada di font tertentu. Kalau tidak ada satu
// pun kandidat, renderer memakai fallback huruf (K/Q/R/B/N/P) supaya papan tetap
// terbaca di container yang minim font.
function ensureFonts() {
  if (glyphFontReady !== null) return glyphFontReady;
  glyphFontReady = false;
  for (const file of BOARD.fontCandidates) {
    if (!fs.existsSync(file)) continue;
    try {
      GlobalFonts.registerFromPath(file, BOARD.fontFamily);
      glyphFontReady = true;
      break;
    } catch { /* coba kandidat berikutnya */ }
  }
  return glyphFontReady;
}

function geometry() {
  const cell = (BOARD.size - BOARD.margin * 2) / 8;
  return { cell, origin: BOARD.margin };
}

function squareToXY(square, orientation) {
  const file = square.charCodeAt(0) - 97;
  const rank = Number(square[1]) - 1;
  const col = orientation === 'black' ? 7 - file : file;
  const row = orientation === 'black' ? rank : 7 - rank;
  const { cell, origin } = geometry();
  return { x: origin + col * cell, y: origin + row * cell, col, row };
}

function drawCoordinates(ctx, orientation) {
  const { cell, origin } = geometry();
  const files = orientation === 'black' ? ['h', 'g', 'f', 'e', 'd', 'c', 'b', 'a'] : ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  const ranks = orientation === 'black' ? ['1', '2', '3', '4', '5', '6', '7', '8'] : ['8', '7', '6', '5', '4', '3', '2', '1'];
  ctx.fillStyle = BOARD.coord;
  ctx.font = 'bold 13px "' + BOARD.fontFamily + '"';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < 8; i += 1) {
    ctx.fillText(files[i], origin + i * cell + cell / 2, origin + cell * 8 + 15);
    ctx.fillText(ranks[i], origin - 16, origin + i * cell + cell / 2);
  }
}

function drawHighlights(ctx, { lastMove, checkSquare, legal, occupied, orientation }) {
  const { cell } = geometry();
  for (const square of [lastMove?.from, lastMove?.to]) {
    if (!square) continue;
    const { x, y } = squareToXY(square, orientation);
    ctx.fillStyle = BOARD.lastMove;
    ctx.fillRect(x, y, cell, cell);
  }
  if (checkSquare) {
    const { x, y } = squareToXY(checkSquare, orientation);
    ctx.fillStyle = BOARD.check;
    ctx.fillRect(x, y, cell, cell);
  }
  const targets = legal || [];
  ctx.fillStyle = BOARD.legal;
  for (const square of targets) {
    if (occupied?.has(square)) continue;
    const { x, y } = squareToXY(square, orientation);
    ctx.beginPath();
    ctx.arc(x + cell / 2, y + cell / 2, cell * 0.14, 0, Math.PI * 2);
    ctx.fill();
  }
  // Tujuan yang berisi bidak lawan ditandai cincin, bukan titik, supaya bidaknya
  // tetap terlihat.
  ctx.strokeStyle = BOARD.legal;
  ctx.lineWidth = Math.max(2, cell * 0.05);
  for (const square of targets) {
    if (!occupied?.has(square)) continue;
    const { x, y } = squareToXY(square, orientation);
    ctx.beginPath();
    ctx.arc(x + cell / 2, y + cell / 2, cell * 0.4, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function drawPieces(ctx, board, orientation, glyphs) {
  const { cell } = geometry();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold ' + Math.round(cell * (glyphs ? 0.78 : 0.34)) + 'px "' + BOARD.fontFamily + ', sans-serif"';
  ctx.lineWidth = 3;
  for (const row of board) {
    for (const cellData of row) {
      if (!cellData) continue;
      const { x, y } = squareToXY(cellData.square, orientation);
      const cx = x + cell / 2;
      const cy = y + cell / 2 + cell * 0.02;
      const white = cellData.color === 'w';

      if (!glyphs) {
        ctx.beginPath();
        ctx.arc(cx, cy, cell * 0.3, 0, Math.PI * 2);
        ctx.fillStyle = white ? BOARD.whitePiece : BOARD.blackPiece;
        ctx.strokeStyle = white ? BOARD.pieceOutline : 'rgba(255, 255, 255, 0.45)';
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = white ? BOARD.blackPiece : BOARD.whitePiece;
        const letter = cellData.type.toUpperCase();
        ctx.fillText(white ? letter : letter.toLowerCase(), cx, cy);
        continue;
      }

      const glyph = GLYPH[cellData.type];
      if (!glyph) continue;
      if (white) {
        ctx.fillStyle = BOARD.whitePiece;
        ctx.strokeStyle = BOARD.pieceOutline;
      } else {
        ctx.fillStyle = BOARD.blackPiece;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
      }
      ctx.fillText(glyph, cx, cy);
      ctx.strokeText(glyph, cx, cy);
    }
  }
}

/**
 * Gambar papan dari FEN.
 * @param {object} options
 * @param {string} options.fen posisi chess.js
 * @param {'white'|'black'} [options.orientation] sudut pandang pemain
 * @param {{from:string,to:string}|null} [options.lastMove]
 * @param {string|null} [options.checkSquare]
 * @param {string[]} [options.legal] tujuan legal dari kotak yang dipilih
 * @param {string[]} [options.occupied] kotak yang berisi bidak (untuk cincin bidik)
 */
function renderBoard(options) {
  const { fen, orientation = 'white', lastMove = null, checkSquare = null, legal = [], occupied = [] } = options;
  const glyphs = ensureFonts();
  const { Chess } = require('chess.js');
  const game = new Chess(fen);
  const canvas = createCanvas(BOARD.size, BOARD.size);
  const ctx = canvas.getContext('2d');
  const { cell, origin } = geometry();

  ctx.fillStyle = BOARD.border;
  ctx.fillRect(0, 0, BOARD.size, BOARD.size);

  for (let row = 0; row < 8; row += 1) {
    for (let col = 0; col < 8; col += 1) {
      ctx.fillStyle = (row + col) % 2 === 0 ? BOARD.light : BOARD.dark;
      ctx.fillRect(origin + col * cell, origin + row * cell, cell, cell);
    }
  }

  const occupiedSet = new Set(occupied);
  drawHighlights(ctx, { lastMove, checkSquare, legal, occupied: occupiedSet, orientation });
  drawPieces(ctx, game.board(), orientation, glyphs);
  drawCoordinates(ctx, orientation);

  return canvas.toBuffer('image/png');
}

module.exports = {
  renderBoard,
  squareToXY,
};
