// Konfigurasi Dragneel Chess.
//
// Semua angka yang boleh berubah ada di sini supaya manager, timer, dan renderer
// tidak menyimpan konstanta sendiri-sendiri.

// Time control 10+0: 10 menit per pemain, tanpa increment.
const TIME_CONTROL = {
  initialMs: 10 * 60 * 1000,
  incrementMs: 0,
};

// Mode waktu. `blitz` = 10 menit per pemain tanpa increment; `unlimited` = tanpa
// jam sama sekali, jadi pertandingan tidak pernah timeout.
const TIME_MODES = {
  blitz: { key: 'blitz', label: '10+0', initialMs: TIME_CONTROL.initialMs, incrementMs: 0 },
  unlimited: { key: 'unlimited', label: 'Tanpa batas', initialMs: null, incrementMs: 0 },
};

const DEFAULT_TIME_MODE = 'blitz';

const TIME_MODE_WORDS = {
  blitz: 'blitz', '10+0': 'blitz', '10': 'blitz', cepat: 'blitz', kilat: 'blitz',
  unlimited: 'unlimited', bebas: 'unlimited', 'tanpa-batas': 'unlimited', tanpabatas: 'unlimited',
  inf: 'unlimited', '∞': 'unlimited', nolimit: 'unlimited', 'no-limit': 'unlimited', santai: 'unlimited',
};

function resolveTimeMode(value) {
  return TIME_MODE_WORDS[String(value == null ? '' : value).toLowerCase().trim()] || null;
}

function timeModeInfo(value) {
  return TIME_MODES[resolveTimeMode(value) || DEFAULT_TIME_MODE];
}

const ELO = {
  initial: 1200,
  kFactor: 32,
};

const DIFFICULTIES = {
  easy: { label: 'Easy', skill: 2, movetimeMs: 300 },
  medium: { label: 'Medium', skill: 8, movetimeMs: 600 },
  hard: { label: 'Hard', skill: 15, movetimeMs: 1000 },
};

// Tantangan PvP hanya hidup sebentar; tombol Accept/Decline kedaluwarsa sendiri.
const CHALLENGE = {
  ttlMs: 60 * 1000,
  sweepMs: 15 * 1000,
};

// Ticker hanya untuk mendeteksi timeout dan menyegarkan jam di pesan.
// Sumber kebenaran waktu tetap `turn_started_at` + sisa waktu di database.
const TIMER = {
  tickMs: 5 * 1000,
};

const BOARD = {
  size: 640,
  margin: 30,
  light: '#e9dfc8',
  dark: '#8a6a4a',
  border: '#10131b',
  coord: '#c9d2e0',
  lastMove: 'rgba(255, 207, 107, 0.45)',
  check: 'rgba(255, 90, 90, 0.65)',
  legal: 'rgba(38, 96, 56, 0.55)',
  whitePiece: '#fbfbf7',
  blackPiece: '#1b1f27',
  pieceOutline: '#0b0d12',
  // Font sistem yang punya glyph catur (U+2654-U+265F).
  fontCandidates: [
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
  ],
  fontFamily: 'DejaVu Sans',
};

// Stockfish dijalankan sebagai proses UCI terpisah. Path bisa dipaksa lewat
// STOCKFISH_PATH; kalau kosong, kandidat di bawah dicoba satu per satu.
const STOCKFISH = {
  envVar: 'STOCKFISH_PATH',
  command: 'stockfish',
  candidates: [
    '/usr/games/stockfish',
    '/usr/bin/stockfish',
    '/usr/local/bin/stockfish',
    '/usr/local/games/stockfish',
  ],
  handshakeTimeoutMs: 10 * 1000,
  moveTimeoutMs: 8 * 1000,
};

// Tingkatan tampilan berdasarkan Elo. Hanya kosmetik untuk kartu profil; tidak
// memengaruhi perhitungan rating.
const TIERS = [
  { min: 0, name: 'Pion', color: '#8e9aae' },
  { min: 1100, name: 'Kuda', color: '#6bf3d0' },
  { min: 1250, name: 'Uskup', color: '#6bb8f3' },
  { min: 1400, name: 'Benteng', color: '#b38bf3' },
  { min: 1550, name: 'Ratu', color: '#f3c96b' },
  { min: 1700, name: 'Raja', color: '#f36b8f' },
];

function tierOf(elo) {
  const value = Number(elo);
  let tier = TIERS[0];
  for (const candidate of TIERS) {
    if (Number.isFinite(value) && value >= candidate.min) tier = candidate;
  }
  return tier;
}

// `progress` dipakai kartu profil untuk bar menuju tingkatan berikutnya.
function tierProgress(elo) {
  const tier = tierOf(elo);
  const index = TIERS.indexOf(tier);
  const next = TIERS[index + 1] || null;
  const value = Number(elo);
  if (!next) return { tier, next: null, progress: 1, toNext: 0 };
  const span = next.min - tier.min;
  const progress = span > 0 ? Math.min(1, Math.max(0, (value - tier.min) / span)) : 1;
  return { tier, next, progress, toNext: Math.max(0, next.min - value) };
}

const HISTORY_PAGE_SIZE = 5;
const LEADERBOARD_SIZE = 10;

// Kartu profil PNG. Ukuran dipilih supaya tetap tajam di Discord tanpa
// melebihi lebar tampilan mobile.
const PROFILE_CARD = {
  width: 1000,
  height: 570,
  fontFamily: 'sans-serif',
};

module.exports = {
  TIME_CONTROL,
  TIME_MODES,
  DEFAULT_TIME_MODE,
  resolveTimeMode,
  timeModeInfo,
  ELO,
  DIFFICULTIES,
  CHALLENGE,
  TIMER,
  BOARD,
  STOCKFISH,
  HISTORY_PAGE_SIZE,
  LEADERBOARD_SIZE,
  TIERS,
  tierOf,
  tierProgress,
  PROFILE_CARD,
};
