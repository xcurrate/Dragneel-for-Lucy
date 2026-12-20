// Membuat aset emoji kustom aplikasi bot: catur, Family 100, dan halaman help.
//
// Jalankan: node scripts/app-emojis.js
// Hasil: assets/app-emojis/*.png (128x128, latar transparan) + preview.png
// Gaya disamakan dengan `server-monitor-emojis.js`: glyph tebal dengan outline
// gelap supaya tetap terbaca di tema terang maupun gelap.
const fs = require('node:fs');
const path = require('node:path');
const { createCanvas } = require('@napi-rs/canvas');

const SIZE = 128;
const OUT_DIR = path.join(__dirname, '..', 'assets', 'app-emojis');
const INK = 'rgba(12,16,22,0.8)';
const LIGHT = '#e5e7eb';

const COLOR = {
  ok: '#22c55e',
  no: '#ef4444',
  warn: '#eab308',
  chess: '#f59e0b',
  white: '#f8fafc',
  black: '#1f2937',
  ui: '#38bdf8',
  f100: '#14b8a6',
  gold: '#fbbf24',
  silver: '#cbd5e1',
  bronze: '#d97706',
  gift: '#f472b6',
};

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.arcTo(x + w, y, x + w, y + radius, radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius);
  ctx.lineTo(x + radius, y + h);
  ctx.arcTo(x, y + h, x, y + h - radius, radius);
  ctx.lineTo(x, y + radius);
  ctx.arcTo(x, y, x + radius, y, radius);
  ctx.closePath();
}

// Bentuk berisi: outline gelap dulu, lalu isi warna.
function fillShape(ctx, color, build, { stroke = 9, ink = INK } = {}) {
  build();
  if (stroke) {
    ctx.strokeStyle = ink;
    ctx.lineWidth = stroke;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
  ctx.fillStyle = color;
  ctx.fill();
}

// Garis tebal: outline gelap di bawah, warna di atas.
function strokeShape(ctx, color, build, { width = 13, ink = INK } = {}) {
  build();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = ink;
  ctx.lineWidth = width + 9;
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

function circle(ctx, x, y, r) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
}

function poly(ctx, points) {
  ctx.beginPath();
  points.forEach(([x, y], index) => (index ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}

function pawnPath(ctx) {
  circle(ctx, 64, 44, 15);
  ctx.fill();
  poly(ctx, [[52, 58], [76, 58], [86, 92], [42, 92]]);
  ctx.fill();
  roundRect(ctx, 38, 94, 52, 13, 5);
  ctx.fill();
}

function drawPawn(ctx, color) {
  ctx.save();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 8;
  ctx.lineJoin = 'round';
  pawnPath(ctx);
  circle(ctx, 64, 44, 15);
  ctx.stroke();
  poly(ctx, [[52, 58], [76, 58], [86, 92], [42, 92]]);
  ctx.stroke();
  roundRect(ctx, 38, 94, 52, 13, 5);
  ctx.stroke();
  ctx.fillStyle = color;
  pawnPath(ctx);
  ctx.restore();
}

function medal(ctx, color, label) {
  ctx.save();
  ctx.lineJoin = 'round';
  // pita
  fillShape(ctx, color, () => poly(ctx, [[46, 18], [64, 46], [82, 18], [92, 30], [64, 62], [36, 30]]), { stroke: 7 });
  fillShape(ctx, color, () => circle(ctx, 64, 80, 30), { stroke: 8 });
  ctx.fillStyle = '#0b1220';
  ctx.font = 'bold 34px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 64, 82);
  ctx.restore();
}

const GLYPHS = {
  'ui_ok': (ctx) => strokeShape(ctx, COLOR.ok, () => poly(ctx, [[30, 68], [54, 92], [98, 38]])),
  'ui_no': (ctx) => {
    strokeShape(ctx, COLOR.no, () => {
      ctx.beginPath();
      ctx.moveTo(36, 36);
      ctx.lineTo(92, 92);
      ctx.moveTo(92, 36);
      ctx.lineTo(36, 92);
    });
  },
  'ui_warn': (ctx) => {
    fillShape(ctx, COLOR.warn, () => poly(ctx, [[64, 20], [110, 102], [18, 102]]));
    ctx.fillStyle = '#0b1220';
    roundRect(ctx, 58, 48, 12, 32, 6);
    ctx.fill();
    circle(ctx, 64, 90, 7);
    ctx.fill();
  },
  'chess_pawn': (ctx) => drawPawn(ctx, COLOR.chess),
  'chess_white': (ctx) => {
    drawPawn(ctx, COLOR.white);
  },
  'chess_black': (ctx) => {
    ctx.save();
    ctx.strokeStyle = LIGHT;
    ctx.lineWidth = 8;
    ctx.lineJoin = 'round';
    pawnPath(ctx);
    circle(ctx, 64, 44, 15);
    ctx.stroke();
    poly(ctx, [[52, 58], [76, 58], [86, 92], [42, 92]]);
    ctx.stroke();
    roundRect(ctx, 38, 94, 52, 13, 5);
    ctx.stroke();
    ctx.fillStyle = COLOR.black;
    pawnPath(ctx);
    ctx.restore();
  },
  'chess_clock': (ctx) => {
    strokeShape(ctx, COLOR.chess, () => circle(ctx, 64, 66, 36), { width: 11 });
    strokeShape(ctx, COLOR.chess, () => {
      ctx.beginPath();
      ctx.moveTo(64, 46);
      ctx.lineTo(64, 68);
      ctx.lineTo(80, 78);
    }, { width: 10 });
    fillShape(ctx, COLOR.chess, () => roundRect(ctx, 54, 14, 20, 12, 4), { stroke: 6 });
  },
  'chess_swords': (ctx) => {
    strokeShape(ctx, COLOR.chess, () => {
      ctx.beginPath();
      ctx.moveTo(28, 100);
      ctx.lineTo(100, 28);
      ctx.moveTo(28, 28);
      ctx.lineTo(100, 100);
    }, { width: 12 });
    strokeShape(ctx, '#94a3b8', () => {
      ctx.beginPath();
      ctx.moveTo(30, 62);
      ctx.lineTo(50, 82);
      ctx.moveTo(98, 62);
      ctx.lineTo(78, 82);
    }, { width: 9 });
  },
  'chess_draw': (ctx) => {
    fillShape(ctx, COLOR.chess, () => roundRect(ctx, 20, 54, 44, 22, 10), { stroke: 7 });
    fillShape(ctx, COLOR.chess, () => roundRect(ctx, 64, 54, 44, 22, 10), { stroke: 7 });
    fillShape(ctx, '#fde68a', () => roundRect(ctx, 50, 48, 28, 34, 10), { stroke: 7 });
  },
  'chess_flag': (ctx) => {
    strokeShape(ctx, '#e2e8f0', () => {
      ctx.beginPath();
      ctx.moveTo(38, 24);
      ctx.lineTo(38, 106);
    }, { width: 10 });
    fillShape(ctx, COLOR.no, () => poly(ctx, [[42, 26], [100, 44], [42, 64]]), { stroke: 7 });
  },
  'chess_bot': (ctx) => {
    fillShape(ctx, COLOR.ui, () => roundRect(ctx, 26, 46, 76, 60, 16));
    strokeShape(ctx, '#cbd5e1', () => {
      ctx.beginPath();
      ctx.moveTo(64, 46);
      ctx.lineTo(64, 26);
    }, { width: 8 });
    fillShape(ctx, COLOR.ok, () => circle(ctx, 64, 22, 8), { stroke: 6 });
    ctx.fillStyle = '#0b1220';
    circle(ctx, 48, 74, 8);
    ctx.fill();
    circle(ctx, 80, 74, 8);
    ctx.fill();
    roundRect(ctx, 50, 90, 28, 7, 3);
    ctx.fill();
  },
  'chess_scroll': (ctx) => {
    fillShape(ctx, '#fde68a', () => roundRect(ctx, 32, 24, 64, 80, 10));
    strokeShape(ctx, COLOR.chess, () => {
      ctx.beginPath();
      ctx.moveTo(46, 48);
      ctx.lineTo(82, 48);
      ctx.moveTo(46, 66);
      ctx.lineTo(82, 66);
      ctx.moveTo(46, 84);
      ctx.lineTo(70, 84);
    }, { width: 8 });
  },
  'ui_trophy': (ctx) => {
    fillShape(ctx, COLOR.gold, () => {
      ctx.beginPath();
      ctx.moveTo(42, 26);
      ctx.lineTo(86, 26);
      ctx.lineTo(78, 66);
      ctx.lineTo(50, 66);
      ctx.closePath();
    });
    strokeShape(ctx, COLOR.gold, () => {
      ctx.beginPath();
      ctx.moveTo(42, 34);
      ctx.quadraticCurveTo(18, 42, 40, 62);
      ctx.moveTo(86, 34);
      ctx.quadraticCurveTo(110, 42, 88, 62);
    }, { width: 8 });
    fillShape(ctx, COLOR.gold, () => roundRect(ctx, 58, 66, 12, 16, 3), { stroke: 6 });
    fillShape(ctx, COLOR.gold, () => roundRect(ctx, 40, 84, 48, 14, 5), { stroke: 6 });
  },
  'ui_chart': (ctx) => {
    [[32, 66, 16, 32], [56, 50, 16, 48], [80, 32, 16, 66]].forEach(([x, y, w, h]) => {
      fillShape(ctx, COLOR.ui, () => roundRect(ctx, x, y, w, h, 5), { stroke: 7 });
    });
    strokeShape(ctx, '#e2e8f0', () => {
      ctx.beginPath();
      ctx.moveTo(26, 58);
      ctx.lineTo(52, 40);
      ctx.lineTo(72, 46);
      ctx.lineTo(100, 22);
    }, { width: 7 });
  },
  'ui_clipboard': (ctx) => {
    fillShape(ctx, COLOR.ui, () => roundRect(ctx, 32, 30, 64, 74, 10));
    fillShape(ctx, '#cbd5e1', () => roundRect(ctx, 50, 20, 28, 16, 6), { stroke: 6 });
    ctx.fillStyle = '#0b1220';
    roundRect(ctx, 44, 52, 40, 7, 3);
    ctx.fill();
    roundRect(ctx, 44, 68, 40, 7, 3);
    ctx.fill();
    roundRect(ctx, 44, 84, 24, 7, 3);
    ctx.fill();
  },
  'ui_flame': (ctx) => {
    fillShape(ctx, '#f97316', () => {
      ctx.beginPath();
      ctx.moveTo(64, 14);
      ctx.bezierCurveTo(96, 44, 104, 62, 96, 84);
      ctx.bezierCurveTo(88, 108, 40, 108, 32, 84);
      ctx.bezierCurveTo(24, 62, 44, 54, 48, 36);
      ctx.bezierCurveTo(56, 48, 60, 30, 64, 14);
      ctx.closePath();
    });
    fillShape(ctx, '#fde047', () => {
      ctx.beginPath();
      ctx.moveTo(64, 58);
      ctx.bezierCurveTo(82, 74, 82, 94, 64, 96);
      ctx.bezierCurveTo(46, 94, 46, 74, 64, 58);
      ctx.closePath();
    }, { stroke: 6 });
  },
  'ui_paw': (ctx) => {
    fillShape(ctx, COLOR.ui, () => {
      ctx.beginPath();
      ctx.ellipse(64, 84, 24, 19, 0, 0, Math.PI * 2);
    });
    [[38, 54, 9], [58, 42, 10], [80, 42, 10], [96, 58, 9]].forEach(([x, y, r]) => {
      fillShape(ctx, COLOR.ui, () => circle(ctx, x, y, r), { stroke: 7 });
    });
  },
  'ui_gamepad': (ctx) => {
    fillShape(ctx, COLOR.ui, () => roundRect(ctx, 16, 46, 96, 50, 22));
    ctx.fillStyle = '#0b1220';
    roundRect(ctx, 34, 62, 26, 8, 3);
    ctx.fill();
    roundRect(ctx, 43, 53, 8, 26, 3);
    ctx.fill();
    circle(ctx, 84, 60, 7);
    ctx.fill();
    circle(ctx, 98, 74, 7);
    ctx.fill();
  },
  'ui_chat': (ctx) => {
    // Gelembung + ekor dalam satu path supaya warnanya ikut terisi.
    fillShape(ctx, COLOR.ui, () => {
      roundRect(ctx, 20, 26, 88, 60, 18);
      ctx.moveTo(42, 84);
      ctx.lineTo(42, 108);
      ctx.lineTo(70, 84);
      ctx.closePath();
    });
    ctx.fillStyle = '#0b1220';
    [[40, 52], [64, 52], [88, 52]].forEach(([x, y]) => {
      circle(ctx, x, y, 6);
      ctx.fill();
    });
  },
  'ui_wrench': (ctx) => {
    strokeShape(ctx, COLOR.ui, () => {
      ctx.beginPath();
      ctx.moveTo(36, 96);
      ctx.lineTo(82, 50);
    }, { width: 14 });
    fillShape(ctx, COLOR.ui, () => {
      ctx.beginPath();
      ctx.arc(88, 42, 20, 0, Math.PI * 2);
    });
    ctx.fillStyle = '#0b1220';
    poly(ctx, [[92, 18], [112, 30], [94, 40]]);
    ctx.fill();
  },
  'ui_gear': (ctx) => {
    ctx.save();
    ctx.translate(64, 64);
    for (let i = 0; i < 8; i++) {
      ctx.save();
      ctx.rotate((Math.PI / 4) * i);
      fillShape(ctx, COLOR.ui, () => roundRect(ctx, -9, -50, 18, 20, 5), { stroke: 6 });
      ctx.restore();
    }
    fillShape(ctx, COLOR.ui, () => circle(ctx, 0, 0, 32));
    ctx.fillStyle = '#0b1220';
    circle(ctx, 0, 0, 14);
    ctx.fill();
    ctx.restore();
  },
  'ui_user': (ctx) => {
    fillShape(ctx, COLOR.ui, () => circle(ctx, 64, 44, 20));
    fillShape(ctx, COLOR.ui, () => {
      ctx.beginPath();
      ctx.moveTo(26, 106);
      ctx.quadraticCurveTo(64, 66, 102, 106);
      ctx.closePath();
    });
  },
  'ui_note': (ctx) => {
    fillShape(ctx, '#fde68a', () => roundRect(ctx, 30, 24, 68, 80, 10));
    strokeShape(ctx, COLOR.chess, () => {
      ctx.beginPath();
      ctx.moveTo(44, 50);
      ctx.lineTo(84, 50);
      ctx.moveTo(44, 68);
      ctx.lineTo(84, 68);
      ctx.moveTo(44, 86);
      ctx.lineTo(68, 86);
    }, { width: 8 });
  },
  'ui_target': (ctx) => {
    strokeShape(ctx, COLOR.no, () => circle(ctx, 64, 64, 38), { width: 10 });
    strokeShape(ctx, COLOR.white, () => circle(ctx, 64, 64, 22), { width: 8 });
    fillShape(ctx, COLOR.no, () => circle(ctx, 64, 64, 9), { stroke: 5 });
  },
  'ui_slider': (ctx) => {
    const rows = [[34, 46], [34, 76], [34, 34]];
    rows.forEach(([x, knob], index) => {
      const y = 34 + index * 30;
      strokeShape(ctx, '#cbd5e1', () => {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(94, y);
      }, { width: 8 });
      fillShape(ctx, COLOR.ui, () => circle(ctx, knob, y, 12), { stroke: 6 });
    });
  },
  'ui_refresh': (ctx) => {
    strokeShape(ctx, COLOR.ui, () => {
      ctx.beginPath();
      ctx.arc(64, 64, 34, Math.PI * 0.25, Math.PI * 1.85);
    }, { width: 12 });
    fillShape(ctx, COLOR.ui, () => poly(ctx, [[92, 16], [104, 44], [74, 42]]), { stroke: 6 });
  },
  'ui_book': (ctx) => {
    fillShape(ctx, COLOR.ui, () => roundRect(ctx, 20, 26, 44, 76, 8));
    fillShape(ctx, '#0ea5e9', () => roundRect(ctx, 64, 26, 44, 76, 8));
    strokeShape(ctx, '#e2e8f0', () => {
      ctx.beginPath();
      ctx.moveTo(64, 26);
      ctx.lineTo(64, 102);
    }, { width: 7 });
  },
  'ui_gift': (ctx) => {
    fillShape(ctx, COLOR.gift, () => roundRect(ctx, 26, 56, 76, 46, 8));
    fillShape(ctx, COLOR.gift, () => roundRect(ctx, 20, 42, 88, 18, 6));
    fillShape(ctx, '#fde68a', () => roundRect(ctx, 58, 42, 12, 60, 4), { stroke: 6 });
    fillShape(ctx, '#fde68a', () => {
      ctx.beginPath();
      ctx.ellipse(48, 34, 14, 10, -0.4, 0, Math.PI * 2);
      ctx.ellipse(80, 34, 14, 10, 0.4, 0, Math.PI * 2);
    }, { stroke: 6 });
  },
  'ui_calc': (ctx) => {
    fillShape(ctx, '#94a3b8', () => roundRect(ctx, 32, 20, 64, 88, 10));
    fillShape(ctx, '#0b1220', () => roundRect(ctx, 42, 30, 44, 20, 4), { stroke: 0 });
    ctx.fillStyle = '#e2e8f0';
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 3; col++) {
        circle(ctx, 46 + col * 18, 64 + row * 16, 5);
        ctx.fill();
      }
    }
  },
  'ui_dice': (ctx) => {
    fillShape(ctx, COLOR.white, () => roundRect(ctx, 24, 24, 80, 80, 18));
    ctx.fillStyle = '#0b1220';
    [[46, 46], [82, 46], [64, 64], [46, 82], [82, 82]].forEach(([x, y]) => {
      circle(ctx, x, y, 8);
      ctx.fill();
    });
  },
  'f100_clue': (ctx) => {
    strokeShape(ctx, COLOR.f100, () => circle(ctx, 54, 54, 28), { width: 11 });
    strokeShape(ctx, '#94a3b8', () => {
      ctx.beginPath();
      ctx.moveTo(76, 76);
      ctx.lineTo(102, 102);
    }, { width: 14 });
  },
  'f100_slot': (ctx) => {
    strokeShape(ctx, COLOR.f100, () => roundRect(ctx, 24, 40, 80, 48, 12), { width: 10 });
  },
  'f100_found': (ctx) => {
    fillShape(ctx, '#0f766e', () => roundRect(ctx, 20, 34, 88, 60, 12), { stroke: 7 });
    strokeShape(ctx, COLOR.ok, () => poly(ctx, [[38, 64], [56, 82], [92, 44]]), { width: 12 });
  },
  'f100_gold': (ctx) => medal(ctx, COLOR.gold, '1'),
  'f100_silver': (ctx) => medal(ctx, COLOR.silver, '2'),
  'f100_bronze': (ctx) => medal(ctx, COLOR.bronze, '3'),
};

// `key` dipakai kode; `name` nama emoji Discord (2-32 karakter, a-z0-9_).
const FILES = Object.keys(GLYPHS);

function render(key) {
  const canvas = createCanvas(SIZE, SIZE);
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, SIZE, SIZE);
  ctx.save();
  GLYPHS[key](ctx);
  ctx.restore();
  return canvas;
}

function preview() {
  const cell = 150;
  const cols = 9;
  const rows = Math.ceil(FILES.length / cols);
  const canvas = createCanvas(cell * cols, 170 * rows);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#313338';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  FILES.forEach((key, index) => {
    const x = (index % cols) * cell + 12;
    const y = Math.floor(index / cols) * 170 + 14;
    ctx.drawImage(render(key), x, y, 124, 124);
    ctx.fillStyle = '#dbdee1';
    ctx.font = 'bold 15px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(key, x + 62, y + 146);
  });
  return canvas;
}

function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  let total = 0;
  for (const key of FILES) {
    const buffer = render(key).toBuffer('image/png');
    fs.writeFileSync(path.join(OUT_DIR, key + '.png'), buffer);
    total += buffer.length;
    if (buffer.length > 256 * 1024) console.warn(`PERINGATAN: ${key}.png > 256 KB`);
  }
  const sheet = preview().toBuffer('image/png');
  fs.writeFileSync(path.join(OUT_DIR, 'preview.png'), sheet);
  console.log(`${FILES.length} emoji, total ${Math.round(total / 1024)} KB, preview ${Math.round(sheet.length / 1024)} KB`);
}

if (require.main === module) main();

module.exports = { render, FILES };
