// Integrasi Stockfish untuk mode PvE.
//
// Stockfish dijalankan sebagai proses terpisah lewat protokol UCI, jadi
// pencarian langkah tidak memblokir event loop bot. Path executable dibaca dari
// STOCKFISH_PATH; kalau kosong, kandidat umum (termasuk PATH) dicoba.
//
// Satu proses dipakai untuk satu langkah lalu dimatikan. Untuk PvE ini cukup:
// langkah AI hanya terjadi sekali per giliran, dan tidak ada state engine yang
// perlu dipertahankan antar langkah.

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { STOCKFISH, DIFFICULTIES } = require('./config');

class ChessAiError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ChessAiError';
  }
}

function resolveBinary() {
  const explicit = String(process.env[STOCKFISH.envVar] || '').trim();
  if (explicit) {
    if (!fs.existsSync(explicit)) {
      throw new ChessAiError(STOCKFISH.envVar + ' menunjuk file yang tidak ada: ' + explicit);
    }
    return explicit;
  }
  for (const candidate of STOCKFISH.candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  for (const dir of String(process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    const file = path.join(dir, STOCKFISH.command);
    if (fs.existsSync(file)) return file;
  }
  throw new ChessAiError('Stockfish tidak ditemukan. Pasang Stockfish lalu set ' + STOCKFISH.envVar + '.');
}

function isAvailable() {
  try { resolveBinary(); return true; } catch { return false; }
}

function difficultyOptions(difficulty) {
  return DIFFICULTIES[difficulty] || DIFFICULTIES.medium;
}

function uciToInput(uci) {
  const text = String(uci || '').trim();
  if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(text)) return null;
  return { from: text.slice(0, 2), to: text.slice(2, 4), promotion: text.length > 4 ? text[4] : null };
}

/**
 * Minta langkah terbaik untuk FEN tertentu.
 * @returns {Promise<{uci:string, from:string, to:string, promotion:string|null}>}
 */
function bestMove(fen, difficulty = 'medium') {
  const options = difficultyOptions(difficulty);
  return new Promise((resolve, reject) => {
    let binary;
    try { binary = resolveBinary(); } catch (error) { reject(error); return; }

    let child;
    try {
      child = spawn(binary, [], { stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (error) {
      reject(new ChessAiError('Gagal menjalankan Stockfish: ' + error.message));
      return;
    }

    let buffer = '';
    let settled = false;
    const timeoutMs = STOCKFISH.handshakeTimeoutMs + options.movetimeMs + STOCKFISH.moveTimeoutMs;

    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { child.kill('SIGKILL'); } catch { /* proses sudah mati */ }
      if (error) reject(error); else resolve(value);
    };

    const timer = setTimeout(() => finish(new ChessAiError('Stockfish tidak menjawab dalam batas waktu.')), timeoutMs);
    timer.unref?.();

    const send = line => {
      try { child.stdin.write(line + '\n'); } catch { /* ditangani oleh event error/close */ }
    };

    child.on('error', error => finish(new ChessAiError('Gagal menjalankan Stockfish: ' + error.message)));
    child.on('close', () => finish(new ChessAiError('Stockfish berhenti sebelum memberi langkah.')));
    child.stderr.on('data', () => { /* Stockfish menulis info ke stderr; abaikan */ });

    child.stdout.on('data', chunk => {
      buffer += chunk.toString();
      let index;
      while ((index = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, index).trim();
        buffer = buffer.slice(index + 1);
        if (!line) continue;
        if (line === 'uciok') {
          send('setoption name Threads value 1');
          send('setoption name Skill Level value ' + options.skill);
          send('position fen ' + fen);
          send('go movetime ' + options.movetimeMs);
          continue;
        }
        if (line.startsWith('bestmove')) {
          const move = line.split(/\s+/)[1];
          const input = uciToInput(move);
          if (!input) finish(new ChessAiError('Stockfish tidak menemukan langkah legal.'));
          else finish(null, { uci: move, ...input });
          return;
        }
      }
    });

    send('uci');
  });
}

module.exports = {
  ChessAiError,
  resolveBinary,
  isAvailable,
  difficultyOptions,
  uciToInput,
  bestMove,
};
