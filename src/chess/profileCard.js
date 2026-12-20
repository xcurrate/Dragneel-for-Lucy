// Kartu profil Dragneel Chess sebagai PNG (@napi-rs/canvas).
//
// Embed teks tetap dikirim bersama gambar supaya angka profil tetap terbaca
// kalau lampiran gagal dimuat (klien lama, preview mati, dsb). Semua data masuk
// lewat parameter, jadi modul ini tidak menyentuh database dan gampang dites.

const { AttachmentBuilder } = require('discord.js');
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const components = require('./components');
const { appEmoji } = require('../services/appEmoji');
const { PROFILE_CARD, tierProgress } = require('./config');

const ATTACHMENT_NAME = 'chess-profile.png';
const FONT = PROFILE_CARD.fontFamily;

const THEME = {
  bgTop: '#0a0e16',
  bgBottom: '#171f2e',
  panel: 'rgba(255, 255, 255, 0.04)',
  stroke: 'rgba(255, 255, 255, 0.09)',
  track: '#242c3a',
  text: '#edf1f8',
  muted: '#8e9aae',
  win: '#48bb78',
  loss: '#f56565',
  draw: '#a0aec0',
};

const FORM_COLOR = { win: THEME.win, loss: THEME.loss, draw: THEME.draw };
const FORM_LETTER = { win: 'M', loss: 'K', draw: 'S' };

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function fillRoundRect(ctx, x, y, w, h, r, color) {
  ctx.fillStyle = color;
  roundRect(ctx, x, y, w, h, r);
  ctx.fill();
}

function withAlpha(hex, alpha) {
  const value = String(hex || '').replace('#', '');
  const full = value.length === 3 ? value.split('').map(ch => ch + ch).join('') : value;
  const int = Number.parseInt(full, 16);
  if (!Number.isFinite(int)) return `rgba(255, 255, 255, ${alpha})`;
  const r = (int >> 16) & 255;
  const g = (int >> 8) & 255;
  const b = int & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

// Nama panjang dipotong dengan elipsis supaya tidak menabrak blok di kanannya.
function fitText(ctx, text, maxWidth) {
  const value = String(text ?? '');
  if (ctx.measureText(value).width <= maxWidth) return value;
  let out = value;
  while (out.length > 1 && ctx.measureText(out + '…').width > maxWidth) out = out.slice(0, -1);
  return out + '…';
}

// GuildMember didahulukan supaya nama dan foto mengikuti server (nickname dan
// avatar khusus server), bukan profil global Discord.
function displayName(user, profile, member = null) {
  return member?.displayName
    || (user && (user.globalName || user.username))
    || profile?.user_id
    || 'Pemain';
}

function avatarUrlOf(user, member = null) {
  const source = member && typeof member.displayAvatarURL === 'function' ? member : user;
  if (!source || typeof source.displayAvatarURL !== 'function') return null;
  try {
    return source.displayAvatarURL({ extension: 'png', size: 256, forceStatic: true });
  } catch {
    return null;
  }
}

// Avatar diambil dari CDN Discord. Kegagalan jaringan bukan alasan gagal
// menggambar kartu: posisinya diisi inisial nama.
async function loadAvatar(url) {
  if (!url) return null;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(3000) });
    if (!response.ok) return null;
    return await loadImage(Buffer.from(await response.arrayBuffer()));
  } catch {
    return null;
  }
}

function drawBackground(ctx, width, height, accent) {
  const gradient = ctx.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, THEME.bgTop);
  gradient.addColorStop(1, THEME.bgBottom);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);

  // Papan catur samar di sudut kanan atas. Alpha mengecil ke arah kiri supaya
  // teksturnya menyatu dengan latar, bukan kotak yang terlihat dipotong.
  const cell = 46;
  const columns = 8;
  for (let row = 0; row < 6; row += 1) {
    for (let col = 0; col < columns; col += 1) {
      if ((row + col) % 2 !== 0) continue;
      const fade = 0.02 + 0.05 * (col / (columns - 1));
      ctx.fillStyle = `rgba(255, 255, 255, ${fade.toFixed(3)})`;
      ctx.fillRect(width - columns * cell + col * cell, row * cell, cell, cell);
    }
  }

  const glow = ctx.createRadialGradient(110, 110, 10, 110, 110, 330);
  glow.addColorStop(0, withAlpha(accent, 0.32));
  glow.addColorStop(1, withAlpha(accent, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);
}

function drawAvatar(ctx, image, name, accent) {
  const cx = 110;
  const cy = 110;
  const radius = 52;

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();
  if (image) {
    ctx.drawImage(image, cx - radius, cy - radius, radius * 2, radius * 2);
  } else {
    ctx.fillStyle = withAlpha(accent, 0.22);
    ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
    ctx.fillStyle = THEME.text;
    ctx.font = `bold 42px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(name || '?').trim().charAt(0).toUpperCase() || '?', cx, cy + 2);
  }
  ctx.restore();

  ctx.beginPath();
  ctx.arc(cx, cy, radius + 3, 0, Math.PI * 2);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 4;
  ctx.stroke();
}

function drawHeader(ctx, { name, profile, tier, image }) {
  drawAvatar(ctx, image, name, tier.color);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  ctx.fillStyle = THEME.text;
  ctx.font = `bold 34px ${FONT}`;
  ctx.fillText(fitText(ctx, name, 560), 186, 100);

  const games = Number(profile?.games || 0);
  const pve = Number(profile?.pveGames || 0);
  const rank = profile?.rank ? 'Peringkat #' + profile.rank : 'Belum berperingkat';
  ctx.fillStyle = THEME.muted;
  ctx.font = `16px ${FONT}`;
  ctx.fillText(fitText(ctx, `${rank} · ${games} PvP · ${pve} PvE`, 620), 186, 130);

  const label = tier.name;
  ctx.font = `bold 15px ${FONT}`;
  const width = ctx.measureText(label).width + 34;
  fillRoundRect(ctx, 186, 144, width, 30, 15, withAlpha(tier.color, 0.16));
  ctx.strokeStyle = withAlpha(tier.color, 0.55);
  ctx.lineWidth = 1.5;
  roundRect(ctx, 186, 144, width, 30, 15);
  ctx.stroke();
  ctx.fillStyle = tier.color;
  ctx.fillText(label, 186 + 17, 164);
}

function drawElo(ctx, { profile, tier, next, progress, toNext }) {
  ctx.textAlign = 'left';
  ctx.fillStyle = THEME.muted;
  ctx.font = `bold 13px ${FONT}`;
  ctx.fillText('ELO', 48, 236);

  ctx.fillStyle = THEME.text;
  ctx.font = `bold 74px ${FONT}`;
  const eloText = String(profile?.elo ?? 0);
  ctx.fillText(eloText, 48, 306);

  const barX = 48;
  const barY = 326;
  const barW = 300;
  fillRoundRect(ctx, barX, barY, barW, 9, 4.5, THEME.track);
  const filled = Math.max(6, Math.round(barW * (Number.isFinite(progress) ? progress : 0)));
  fillRoundRect(ctx, barX, barY, filled, 9, 4.5, tier.color);

  ctx.fillStyle = THEME.muted;
  ctx.font = `14px ${FONT}`;
  const hint = next ? `${toNext} Elo lagi ke ${next.name}` : 'Tingkatan tertinggi';
  ctx.fillText(hint, 48, 360);
}

function drawWinRate(ctx, profile) {
  const cx = 812;
  const cy = 268;
  const radius = 88;
  const thickness = 24;

  const games = Number(profile?.games || 0);
  const wins = Number(profile?.wins || 0);
  const rate = games > 0 ? Math.min(1, wins / games) : 0;

  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.strokeStyle = THEME.track;
  ctx.lineWidth = thickness;
  ctx.stroke();

  if (rate > 0) {
    ctx.beginPath();
    ctx.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * rate);
    ctx.strokeStyle = THEME.win;
    ctx.lineWidth = thickness;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.lineCap = 'butt';
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = THEME.text;
  ctx.font = `bold 42px ${FONT}`;
  ctx.fillText(games > 0 ? Math.round(rate * 100) + '%' : '—', cx, cy + 8);

  ctx.fillStyle = THEME.muted;
  ctx.font = `14px ${FONT}`;
  ctx.fillText(games > 0 ? 'win rate' : 'belum ada PvP', cx, cy + 38);
}

function drawStatBoxes(ctx, profile) {
  const boxes = [
    { label: 'Menang', value: profile?.wins, color: THEME.win },
    { label: 'Kalah', value: profile?.losses, color: THEME.loss },
    { label: 'Seri', value: profile?.draws, color: THEME.draw },
  ];
  const width = 196;
  const height = 96;
  const gap = 16;
  const y = 386;

  boxes.forEach((box, index) => {
    const x = 48 + index * (width + gap);
    fillRoundRect(ctx, x, y, width, height, 14, THEME.panel);
    ctx.strokeStyle = THEME.stroke;
    ctx.lineWidth = 1;
    roundRect(ctx, x, y, width, height, 14);
    ctx.stroke();

    fillRoundRect(ctx, x + 18, y + 24, 6, 18, 3, box.color);

    ctx.textAlign = 'left';
    ctx.fillStyle = THEME.muted;
    ctx.font = `14px ${FONT}`;
    ctx.fillText(box.label, x + 34, y + 38);

    ctx.fillStyle = THEME.text;
    ctx.font = `bold 34px ${FONT}`;
    ctx.fillText(String(Number(box.value || 0)), x + 18, y + 78);
  });
}

function drawForm(ctx, recent) {
  ctx.textAlign = 'left';
  ctx.fillStyle = THEME.muted;
  ctx.font = `bold 13px ${FONT}`;
  ctx.fillText('10 PERTANDINGAN TERAKHIR', 48, 512);

  if (!recent.length) {
    ctx.fillStyle = THEME.muted;
    ctx.font = `15px ${FONT}`;
    ctx.fillText('Belum ada pertandingan selesai', 48, 540);
    return;
  }

  const radius = 13;
  recent.slice(0, 10).forEach((result, index) => {
    const cx = 48 + radius + index * 32;
    const cy = 540;
    const color = FORM_COLOR[result] || THEME.draw;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fillStyle = withAlpha(color, 0.22);
    ctx.fill();
    ctx.strokeStyle = withAlpha(color, 0.75);
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.font = `bold 13px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(FORM_LETTER[result] || '?', cx, cy + 5);
    ctx.textAlign = 'left';
  });
}

function drawFooter(ctx, width, height) {
  ctx.textAlign = 'right';
  ctx.fillStyle = THEME.muted;
  ctx.font = `13px ${FONT}`;
  ctx.fillText('Dragneel Chess · Elo hanya dari PvP', width - 48, height - 22);
  ctx.textAlign = 'left';
}

/**
 * Gambar kartu profil.
 * @param {object} options
 * @param {string} options.name nama tampilan pemain
 * @param {string|null} [options.avatarUrl] URL avatar Discord
 * @param {Buffer|object|null} [options.avatarImage] avatar yang sudah dimuat (untuk tes)
 * @param {object} options.profile hasil ranking.profile()
 * @param {string[]} [options.recent] hasil ranking.recentResults()
 * @returns {Promise<Buffer>} PNG
 */
async function renderProfileCard({ name, avatarUrl = null, avatarImage = null, profile, recent = [] }) {
  const { width, height } = PROFILE_CARD;
  const { tier, next, progress, toNext } = tierProgress(profile?.elo);

  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');

  const image = avatarImage || await loadAvatar(avatarUrl);

  drawBackground(ctx, width, height, tier.color);
  drawHeader(ctx, { name, profile, tier, image });

  ctx.strokeStyle = THEME.stroke;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(48, 192);
  ctx.lineTo(width - 48, 192);
  ctx.stroke();

  drawElo(ctx, { profile, tier, next, progress, toNext });
  drawWinRate(ctx, profile);
  drawStatBoxes(ctx, profile);
  drawForm(ctx, recent);
  drawFooter(ctx, width, height);

  return canvas.toBuffer('image/png');
}

// Payload siap kirim: hanya gambar, tanpa teks. Embed teks lama dipakai sebagai
// cadangan kalau render gagal, supaya perintah tetap menjawab sesuatu.
async function profileMessage(user, profile, recent = [], { member = null } = {}) {
  const name = displayName(user, profile, member);
  try {
    const buffer = await renderProfileCard({ name, avatarUrl: avatarUrlOf(user, member), profile, recent });
    return { files: [new AttachmentBuilder(buffer, { name: ATTACHMENT_NAME })] };
  } catch {
    try {
      return { embeds: [components.profileEmbed(user, profile)] };
    } catch {
      const no = appEmoji.emoji('ui_no', '❌');
      return { content: no + ' Gagal membuat kartu profil. Coba lagi sebentar lagi.' };
    }
  }
}

module.exports = {
  ATTACHMENT_NAME,
  renderProfileCard,
  profileMessage,
  displayName,
  avatarUrlOf,
};
