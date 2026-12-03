// `d sticker add <nama> [tag...]` — buat sticker server dari media (PNG/JPG/
// WebP/GIF). GIF animasi dikonversi ke APNG karena Discord tidak menerima GIF.
const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const { convertToSticker } = require('../services/stickerMaker');

const MEDIA_EXT = /\.(png|jpe?g|webp|gif|apng)(?:\?|$)/i;

function safeName(value, fallback = 'sticker') {
  const text = String(value || '')
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/[^A-Za-z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  const name = (text || fallback).slice(0, 30);
  return name.length >= 2 ? name : 'sticker';
}

function tagsFrom(value) {
  return String(value || '').split(/[,;]/).map(item => item.trim()).filter(Boolean).join(', ').slice(0, 200);
}

function isMediaAttachment(attachment) {
  return Boolean(attachment)
    && (String(attachment.contentType || '').startsWith('image/')
      || MEDIA_EXT.test(attachment.url || '')
      || MEDIA_EXT.test(attachment.name || ''));
}

async function mediaFromMessage(message) {
  const own = [...(message.attachments?.values?.() || message.attachments || [])].find(isMediaAttachment);
  if (own) return { url: own.url, name: own.name, contentType: own.contentType };
  const refId = message.reference?.messageId;
  if (refId) {
    const ref = await message.channel?.messages?.fetch?.(refId).catch(() => null);
    if (ref) {
      const att = [...(ref.attachments?.values?.() || ref.attachments || [])].find(isMediaAttachment);
      if (att) return { url: att.url, name: att.name, contentType: att.contentType };
      const sticker = ref.stickers?.first?.() || [...(ref.stickers?.values?.() || [])][0];
      if (sticker?.url) return { url: sticker.url, name: sticker.name, contentType: 'image/png' };
    }
  }
  return null;
}

function urlFromArgs(args) {
  return (args || []).find(arg => /^https?:\/\//i.test(arg)) || null;
}

async function download(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Gagal mengunduh media (' + response.status + ').');
  return {
    buffer: Buffer.from(await response.arrayBuffer()),
    contentType: response.headers?.get?.('content-type') || '',
  };
}

async function handleStickerCommand(message, args, prefix, deps = {}) {
  const send = deps.send || ((m, payload) => m.reply(payload));
  const sub = String(args[0] || '').toLowerCase();
  if (!['add', 'tambah'].includes(sub)) {
    return send(message, {
      content: 'Format: `' + prefix + ' sticker add <nama> [tag1, tag2]` — balas pesan berisi gambar/GIF atau sertakan URL.',
    });
  }
  if (!message.guild) return send(message, { content: 'Perintah ini hanya bisa dipakai di server.' });
  const canManage = message.member?.permissions?.has?.(PermissionFlagsBits.ManageGuildExpressions)
    || deps.isAdmin?.(message)
    || deps.isDeveloper?.(message);
  if (!canManage) return send(message, { content: '⛔ Butuh izin Manage Expressions (admin) atau developer.' });

  const urlArg = urlFromArgs(args.slice(1));
  const nameArg = args[1] && !/^https?:\/\//i.test(args[1]) ? args[1] : null;
  const tagsArg = args.slice(2).filter(arg => !/^https?:\/\//i.test(arg)).join(' ');
  const media = urlArg ? { url: urlArg, name: nameArg, contentType: '' } : await mediaFromMessage(message);
  if (!media) {
    return send(message, { content: 'Media tidak ditemukan. Balas pesan berisi gambar/GIF atau sertakan URL.' });
  }
  const name = safeName(nameArg || media.name, 'sticker');
  const tags = tagsFrom(tagsArg || name);

  let buffer;
  try {
    const downloaded = await download(media.url);
    buffer = await convertToSticker(downloaded.buffer, downloaded.contentType || media.contentType);
  } catch (error) {
    return send(message, { content: '❌ ' + (error.message || 'Gagal membuat sticker.') });
  }

  try {
    const created = await message.guild.stickers.create({
      attachment: buffer,
      name,
      tags,
      description: '',
      reason: 'Sticker dari media oleh ' + (message.author?.username || message.author?.id || 'user'),
    });
    return send(message, {
      embeds: [new EmbedBuilder()
        .setColor(0x57F287)
        .setTitle('✅ Sticker Dibuat')
        .setDescription('**' + (created?.name || name) + '**' + (tags ? ' — ' + tags : ''))],
    });
  } catch (error) {
    return send(message, { content: '❌ Gagal membuat sticker: ' + (error.message || 'unknown') });
  }
}

module.exports = {
  handleStickerCommand, mediaFromMessage, safeName, tagsFrom, isMediaAttachment, urlFromArgs, download,
};
