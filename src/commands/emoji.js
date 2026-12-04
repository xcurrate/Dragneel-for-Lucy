// `d emoji add <nama> [URL]` — buat emoji server dari gambar/URL.
const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const UPNG = require('upng-js');

const MEDIA_EXT = /\.(png|jpe?g|webp|gif)(?:\?|$)/i;
const MAX_EMOJI_BYTES = 256 * 1024;
const MAX_MEDIA_BYTES = 10 * 1024 * 1024;

function safeName(value, fallback = 'emoji') {
  const text = String(value || '')
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/[^A-Za-z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  const name = (text || fallback).slice(0, 32);
  return name.length >= 2 ? name : 'emoji';
}

function isImageAttachment(attachment) {
  return Boolean(attachment)
    && (String(attachment.contentType || '').startsWith('image/')
      || MEDIA_EXT.test(attachment.url || '')
      || MEDIA_EXT.test(attachment.name || ''));
}

function emojiUrlFromToken(value) {
  const match = String(value || '').match(/^<a?:([A-Za-z0-9_]+):(\d+)>$/);
  if (!match) return null;
  const animated = String(value).startsWith('<a:');
  return `https://cdn.discordapp.com/emojis/${match[2]}.${animated ? 'gif' : 'png'}?size=128&quality=lossless`;
}

function urlFromArgs(args = []) {
  for (const arg of args) {
    const tokenUrl = emojiUrlFromToken(arg);
    if (tokenUrl) return tokenUrl;
    if (/^https?:\/\//i.test(arg)) return arg;
  }
  return null;
}

async function mediaFromMessage(message) {
  const own = [...(message.attachments?.values?.() || message.attachments || [])].find(isImageAttachment);
  if (own) return { url: own.url, name: own.name, contentType: own.contentType };
  const refId = message.reference?.messageId;
  if (!refId) return null;
  const ref = await message.channel?.messages?.fetch?.(refId).catch(() => null);
  if (!ref) return null;
  const attachment = [...(ref.attachments?.values?.() || ref.attachments || [])].find(isImageAttachment);
  if (attachment) return { url: attachment.url, name: attachment.name, contentType: attachment.contentType };
  const sticker = ref.stickers?.first?.() || [...(ref.stickers?.values?.() || [])][0];
  if (sticker?.url) return { url: sticker.url, name: sticker.name, contentType: 'image/png' };
  return null;
}

async function download(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Gagal mengunduh gambar (' + response.status + ').');
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > MAX_MEDIA_BYTES) throw new Error('Gambar terlalu besar untuk diproses (maks 10 MB).');
  return buffer;
}

function fitRect(width, height, size) {
  const scale = Math.min(size / width, size / height);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

// Render ulang gambar dan coba beberapa ukuran/kedalaman warna sampai <=256 KB.
// GIF/WebP juga dirender menjadi emoji statis (frame pertama) agar formatnya
// diterima konsisten oleh endpoint emoji Discord.
async function optimizeEmoji(buffer) {
  if (!buffer?.length) throw new Error('Gambar kosong.');
  const image = await loadImage(buffer);
  const sizes = [128, 96, 64, 48, 32];
  const colors = [256, 128, 64, 32, 16];
  for (const size of sizes) {
    const rect = fitRect(image.width, image.height, size);
    const canvas = createCanvas(size, size);
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(image, Math.round((size - rect.width) / 2), Math.round((size - rect.height) / 2), rect.width, rect.height);
    const rgba = ctx.getImageData(0, 0, size, size).data;
    for (const cnum of colors) {
      const png = Buffer.from(UPNG.encode([rgba.buffer], size, size, cnum));
      if (png.length <= MAX_EMOJI_BYTES) return png;
    }
  }
  throw new Error('Gambar masih melebihi batas emoji Discord setelah otomatis dikompres.');
}

async function handleEmojiCommand(message, args, prefix, deps = {}) {
  const send = deps.send || ((m, payload) => m.reply(payload));
  const sub = String(args[0] || '').toLowerCase();
  if (!['add', 'tambah', 'create', 'buat'].includes(sub)) {
    return send(message, {
      content: `Format: \`${prefix} emoji add <nama> [URL]\` — atau balas pesan berisi gambar.`,
    });
  }
  if (!message.guild) return send(message, { content: 'Perintah ini hanya bisa dipakai di server.' });
  const canManage = message.member?.permissions?.has?.(PermissionFlagsBits.ManageGuildExpressions)
    || deps.isAdmin?.(message)
    || deps.isDeveloper?.(message);
  if (!canManage) return send(message, { content: '⛔ Butuh izin Manage Expressions (admin) atau developer.' });

  const rest = args.slice(1);
  const media = await mediaFromMessage(message);
  const url = urlFromArgs(rest) || media?.url;
  if (!url) return send(message, { content: 'Gambar tidak ditemukan. Balas pesan berisi gambar atau sertakan URL.' });
  const nameArg = rest.find(arg => !/^https?:\/\//i.test(arg) && !/^<a?:[A-Za-z0-9_]+:\d+>$/.test(arg));
  const name = safeName(nameArg, 'emoji');

  let buffer;
  try {
    buffer = await optimizeEmoji(await download(url));
  } catch (error) {
    return send(message, { content: '❌ ' + (error.message || 'Gagal memproses gambar.') });
  }

  try {
    const created = await message.guild.emojis.create({
      attachment: buffer,
      name,
      reason: 'Emoji dari gambar oleh ' + (message.author?.username || message.author?.id || 'user'),
    });
    const token = created?.toString?.() || `<${created?.animated ? 'a' : ''}:${created?.name || name}:${created?.id || ''}>`;
    return send(message, {
      embeds: [new EmbedBuilder()
        .setColor(0x57F287)
        .setTitle('✅ Emoji Dibuat')
        .setDescription(`${token}\nNama: **${created?.name || name}**`)],
    });
  } catch (error) {
    return send(message, { content: '❌ Gagal membuat emoji: ' + (error.message || 'unknown') });
  }
}

module.exports = { handleEmojiCommand, safeName, isImageAttachment, emojiUrlFromToken, urlFromArgs, mediaFromMessage, download, optimizeEmoji, MAX_EMOJI_BYTES };
