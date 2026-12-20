// Membuat aset emoji untuk laporan server monitoring.
//
// Jalankan: node scripts/server-monitor-emojis.js
// Hasil: assets/server-monitor/*.png (128x128, latar transparan) + preview.png
// Nama berkas sama dengan nama emoji yang diunggah ke aplikasi bot, karena
// `sync()` mencocokkan emoji aplikasi berdasarkan nama.
const fs = require('node:fs');
const path = require('node:path');
const { createCanvas } = require('@napi-rs/canvas');

const SIZE = 128;
const OUT_DIR = path.join(__dirname, '..', 'assets', 'server-monitor');

const COLORS = {
  new: '#22c55e',
  existing: '#3b82f6',
  rejoined: '#eab308',
  left: '#ef4444',
  stats: '#8b5cf6',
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

// Badan "server rack": kotak membulat dengan dua slot dan lampu indikator.
function drawServer(ctx, color, { slots = 2 } = {}) {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 3;
  roundRect(ctx, 18, 18, 84, 78, 15);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();

  roundRect(ctx, 18, 18, 84, 78, 15);
  ctx.lineWidth = 7;
  ctx.strokeStyle = 'rgba(12,16,22,0.75)';
  ctx.stroke();

  const slotY = slots === 2 ? [34, 60] : [47];
  slotY.forEach((y, index) => {
    roundRect(ctx, 30, y, 50, 15, 6);
    ctx.fillStyle = index === 0 ? 'rgba(255,255,255,0.95)' : 'rgba(255,255,255,0.6)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(86, y + 7.5, 4.2, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(12,16,22,0.55)';
    ctx.fill();
  });
}

function badgeBase(ctx, x, y) {
  ctx.beginPath();
  ctx.arc(x, y, 23, 0, Math.PI * 2);
  ctx.fillStyle = '#0b1220';
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
}

function drawPlus(ctx, x, y) {
  ctx.fillStyle = '#ffffff';
  roundRect(ctx, x - 13, y - 4, 26, 8, 4);
  ctx.fill();
  roundRect(ctx, x - 4, y - 13, 8, 26, 4);
  ctx.fill();
}

function drawMinus(ctx, x, y) {
  ctx.fillStyle = '#ffffff';
  roundRect(ctx, x - 13, y - 4, 26, 8, 4);
  ctx.fill();
}

function drawArrowRight(ctx, x, y) {
  ctx.fillStyle = '#ffffff';
  roundRect(ctx, x - 14, y - 4, 18, 8, 4);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(x + 2, y - 12);
  ctx.lineTo(x + 15, y);
  ctx.lineTo(x + 2, y + 12);
  ctx.closePath();
  ctx.fill();
}

// Panah melingkar untuk status rejoin.
function drawRotate(ctx, x, y) {
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(x, y, 12, -Math.PI * 0.15, Math.PI * 1.15);
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(x + 2, y - 19);
  ctx.lineTo(x + 15, y - 11);
  ctx.lineTo(x + 2, y - 3);
  ctx.closePath();
  ctx.fill();
}

function drawCheck(ctx, x, y) {
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 8;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x - 11, y);
  ctx.lineTo(x - 3, y + 9);
  ctx.lineTo(x + 12, y - 10);
  ctx.stroke();
}

// Tumpukan server untuk "pernah bergabung": dua badan server bertumpuk.
function drawServerStack(ctx, color) {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 3;
  roundRect(ctx, 38, 12, 74, 52, 12);
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.fill();
  ctx.restore();

  roundRect(ctx, 38, 12, 74, 52, 12);
  ctx.lineWidth = 6;
  ctx.strokeStyle = 'rgba(12,16,22,0.6)';
  ctx.stroke();

  roundRect(ctx, 16, 48, 88, 62, 14);
  ctx.fillStyle = color;
  ctx.fill();
  roundRect(ctx, 16, 48, 88, 62, 14);
  ctx.lineWidth = 7;
  ctx.strokeStyle = 'rgba(12,16,22,0.75)';
  ctx.stroke();

  roundRect(ctx, 28, 62, 50, 13, 5);
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.fill();
  roundRect(ctx, 28, 83, 50, 13, 5);
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(86, 68, 4, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(12,16,22,0.55)';
  ctx.fill();
}

// Ikon statistik: tiga batang naik + panah tren.
function drawStats(ctx) {
  const color = COLORS.stats;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 3;
  roundRect(ctx, 14, 18, 100, 92, 18);
  ctx.fillStyle = '#111827';
  ctx.fill();
  ctx.restore();

  roundRect(ctx, 14, 18, 100, 92, 18);
  ctx.lineWidth = 7;
  ctx.strokeStyle = 'rgba(12,16,22,0.75)';
  ctx.stroke();

  const bars = [
    { x: 32, h: 26 },
    { x: 56, h: 44 },
    { x: 80, h: 60 },
  ];
  for (const bar of bars) {
    roundRect(ctx, bar.x, 96 - bar.h, 16, bar.h, 6);
    ctx.fillStyle = color;
    ctx.fill();
  }

  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(30, 62);
  ctx.lineTo(52, 44);
  ctx.lineTo(70, 52);
  ctx.lineTo(94, 26);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath();
  ctx.moveTo(99, 22);
  ctx.lineTo(84, 24);
  ctx.lineTo(94, 36);
  ctx.closePath();
  ctx.fill();
}

function render(kind) {
  const canvas = createCanvas(SIZE, SIZE);
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, SIZE, SIZE);

  if (kind === 'stats') {
    drawStats(ctx);
    return canvas;
  }
  if (kind === 'total') {
    drawServerStack(ctx, '#38bdf8');
    return canvas;
  }

  drawServer(ctx, COLORS[kind], { slots: kind === 'existing' ? 1 : 2 });
  const bx = 98;
  const by = 99;
  if (kind === 'new') { badgeBase(ctx, bx, by); drawPlus(ctx, bx, by); }
  if (kind === 'existing') { badgeBase(ctx, bx, by); drawCheck(ctx, bx, by); }
  if (kind === 'rejoined') { badgeBase(ctx, bx, by); drawRotate(ctx, bx, by); }
  if (kind === 'left') { badgeBase(ctx, bx, by); drawArrowRight(ctx, bx, by); }
  return canvas;
}

const FILES = ['new', 'existing', 'rejoined', 'left', 'total', 'stats'];
const NAMES = {
  new: 'srv_new',
  existing: 'srv_existing',
  rejoined: 'srv_rejoin',
  left: 'srv_left',
  total: 'srv_total',
  stats: 'srv_stats',
};
const LABELS = {
  new: 'NEW',
  existing: 'EXISTING',
  rejoined: 'REJOINED',
  left: 'LEFT',
  total: 'TOTAL',
  stats: 'STATS',
};

function preview() {
  const cell = 160;
  const canvas = createCanvas(cell * FILES.length, 210);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#313338';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  FILES.forEach((kind, index) => {
    const icon = render(kind);
    const x = index * cell + 16;
    ctx.drawImage(icon, x, 20, 128, 128);
    ctx.fillStyle = '#dbdee1';
    ctx.font = 'bold 20px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(LABELS[kind], x + 64, 180);
    ctx.fillStyle = '#949ba4';
    ctx.font = '16px monospace';
    ctx.fillText(NAMES[kind], x + 64, 200);
  });
  return canvas;
}

function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  for (const kind of FILES) {
    const buffer = render(kind).toBuffer('image/png');
    const file = path.join(OUT_DIR, NAMES[kind] + '.png');
    fs.writeFileSync(file, buffer);
    console.log(`${NAMES[kind]}.png  ${buffer.length} bytes`);
  }
  const sheet = preview().toBuffer('image/png');
  fs.writeFileSync(path.join(OUT_DIR, 'preview.png'), sheet);
  console.log(`preview.png  ${sheet.length} bytes`);
}

if (require.main === module) main();

module.exports = { render, NAMES, FILES, COLORS };
