// Status channel voice: `d vcstatus <teks>` dan `/vcstatus`.
// discord.js 14.27 belum membungkus endpoint ini, jadi route REST-nya
// dipanggil langsung: PUT /channels/{id}/voice-status (status null = hapus).
//
// Mode `kunci` menyimpan teks ke voiceStatusStorage; penjaga di
// services/voiceStatusGuard memasangnya ulang kalau bot lain mengubahnya.
const {
  SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags, Routes,
} = require('discord.js');
const storage = require('../utils/voiceStatusStorage');
const guard = require('../services/voiceStatusGuard');

const MAX_LENGTH = 500;
const VOICE_TYPES = new Set([ChannelType.GuildVoice, ChannelType.GuildStageVoice]);
const CLEAR_WORDS = new Set(['clear', 'hapus', 'reset', 'kosongkan', 'off', '-', '—']);
const MODE_WORDS = new Map([
  ['pasang', 'set'], ['set', 'set'],
  ['kunci', 'lock'], ['lock', 'lock'], ['permanen', 'lock'], ['tetap', 'lock'], ['pin', 'lock'],
  ['lepas', 'unlock'], ['unlock', 'unlock'], ['buka', 'unlock'], ['bukakunci', 'unlock'],
]);
const MANAGE_PERMS = [PermissionFlagsBits.ManageChannels, PermissionFlagsBits.SetVoiceChannelStatus]
  .filter(perm => perm !== undefined);

function normalizeText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

// Argumen: `[#channel|ID] [pasang|kunci|lepas] <teks...>`.
function parseArgs(args = []) {
  const parts = args.map(value => String(value));
  let channelId = '';
  const mention = /^<#(\d{17,20})>$/.exec(parts[0] || '');
  if (mention) {
    channelId = mention[1];
    parts.shift();
  } else if (/^\d{17,20}$/.test(parts[0] || '')) {
    channelId = parts.shift();
  }
  let mode = '';
  const head = (parts[0] || '').toLowerCase();
  if (MODE_WORDS.has(head)) {
    mode = MODE_WORDS.get(head);
    parts.shift();
  }
  const text = normalizeText(parts.join(' '));
  if (!mode) mode = CLEAR_WORDS.has(text.toLowerCase()) ? 'clear' : 'set';
  return { channelId, text: mode === 'clear' ? '' : text, mode };
}

function validateText(text) {
  if (!text) return '❌ Teks status tidak boleh kosong. Contoh: `d vcstatus Mabar jam 8 malam`.';
  if (text.length > MAX_LENGTH) {
    return `❌ Teks status maksimal ${MAX_LENGTH} karakter (sekarang ${text.length}).`;
  }
  return '';
}

function hasPermission(member) {
  if (!member?.permissions?.has) return false;
  return MANAGE_PERMS.some(perm => member.permissions.has(perm));
}

// Cache voice state bisa basi (mis. intent GuildVoiceStates tidak aktif), jadi
// saat perintah dipakai state diambil langsung dari REST supaya channel yang
// diedit benar-benar channel yang sedang dimasuki.
async function currentVoiceChannel({ guild, member, userId }) {
  const id = userId || member?.id;
  const fresh = id
    ? await guild?.voiceStates?.fetch?.(id, { force: true }).catch(() => null)
    : null;
  return fresh?.channel || member?.voice?.channel || null;
}

// Tanpa argumen channel, status dipasang ke channel voice yang sedang dimasuki.
async function resolveChannel({ guild, member, channelId, userId }) {
  if (channelId) {
    const channel = guild?.channels?.cache?.get(channelId)
      || await guild?.channels?.fetch?.(channelId).catch(() => null);
    if (!channel) return { error: '❌ Channel tidak ditemukan di server ini.' };
    if (!VOICE_TYPES.has(channel.type)) return { error: `❌ **#${channel.name}** bukan channel voice.` };
    return { channel };
  }
  const current = await currentVoiceChannel({ guild, member, userId });
  if (!current) {
    return { error: '❌ Kamu belum masuk channel voice. Masuk dulu, atau sebut channel-nya: `d vcstatus #channel teks`.' };
  }
  if (!VOICE_TYPES.has(current.type)) return { error: `❌ **#${current.name}** bukan channel voice.` };
  return { channel: current };
}

function describeError(error) {
  const code = error?.code ?? error?.status;
  if (code === 50013 || code === 403) return '❌ Bot tidak punya izin **Manage Channels** di channel itu.';
  if (code === 50035) return `❌ Status ditolak Discord — maksimal ${MAX_LENGTH} karakter.`;
  if (code === 10003 || code === 404) return '❌ Channel tidak ditemukan atau status channel ini tidak didukung Discord.';
  return '❌ Gagal mengubah status channel voice: ' + (error?.message || 'kesalahan tidak diketahui');
}

async function applyStatus(rest, channelId, text) {
  await rest.put(Routes.channelVoiceStatus(channelId), { body: { status: text ? text : null } });
}

function successText(channel, text) {
  return text
    ? `✅ Status **#${channel.name}** diubah:\n> ${text}`
    : `🧹 Status **#${channel.name}** dihapus.`;
}

// Kunci disimpan SEBELUM status dikirim: paket gateway dari perubahan kita
// sendiri bisa tiba lebih dulu, dan kalau teks kunci masih yang lama penjaga
// akan mengembalikannya ke teks lama.
async function lockAndApply(rest, guildId, channelId, text) {
  const previous = storage.getLock(guildId, channelId);
  storage.setLock(guildId, channelId, text);
  guard.arm(channelId);
  try {
    await applyStatus(rest, channelId, text);
  } catch (error) {
    if (previous) storage.setLock(guildId, channelId, previous.text);
    else storage.removeLock(guildId, channelId);
    throw error;
  }
}

async function runMode({ mode, rest, guildId, channel, text }) {
  if (mode === 'lock') {
    await lockAndApply(rest, guildId, channel.id, text);
    return `🔒 Status **#${channel.name}** dikunci:\n> ${text}\nKalau bot lain mengubahnya, Dragneel memasangnya ulang. Lepas dengan \`vcstatus lepas\`.`;
  }
  if (mode === 'unlock') {
    const removed = storage.removeLock(guildId, channel.id);
    guard.arm(channel.id);
    return removed
      ? `🔓 Kunci status **#${channel.name}** dilepas. Teks terakhir dibiarkan terpasang.`
      : `ℹ️ Status **#${channel.name}** memang tidak sedang dikunci.`;
  }
  if (mode === 'clear') {
    storage.removeLock(guildId, channel.id);
    guard.arm(channel.id);
    await applyStatus(rest, channel.id, '');
    return successText(channel, '');
  }
  const locked = storage.getLock(guildId, channel.id);
  if (locked) {
    await lockAndApply(rest, guildId, channel.id, text);
    return `${successText(channel, text)}\n🔒 Kunci diperbarui, teks baru ini yang dijaga.`;
  }
  await applyStatus(rest, channel.id, text);
  return successText(channel, text);
}

async function handleVoiceStatusCommand(message, args = [], prefix = 'd', deps = {}) {
  const send = deps.send || ((payload) => message.reply(payload));
  const isDeveloper = deps.isDeveloper || (() => false);
  if (!message.guildId || message.author?.bot) return null;
  if (!hasPermission(message.member) && !isDeveloper(message)) {
    return send({ content: '❌ Butuh izin **Manage Channels** (atau developer bot) untuk mengubah status channel voice.' });
  }

  const parsed = parseArgs(args);
  if (parsed.mode === 'set' || parsed.mode === 'lock') {
    const invalid = validateText(parsed.text);
    if (invalid) return send({ content: invalid });
  }

  const target = await resolveChannel({
    guild: message.guild, member: message.member, channelId: parsed.channelId, userId: message.author?.id,
  });
  if (target.error) return send({ content: target.error });

  try {
    const content = await runMode({
      mode: parsed.mode,
      rest: message.client.rest,
      guildId: message.guildId,
      channel: target.channel,
      text: parsed.text,
    });
    return send({ content });
  } catch (error) {
    console.error('[VoiceStatus]', error?.message || error);
    return send({ content: describeError(error) });
  }
}

const data = new SlashCommandBuilder()
  .setName('vcstatus')
  .setDescription('Atur, kunci, atau hapus status channel voice')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
  .addStringOption(o => o.setName('mode')
    .setDescription('pasang = sekali, kunci = dijaga otomatis, lepas = buka kunci, hapus = kosongkan')
    .setRequired(false)
    .addChoices(
      { name: 'pasang', value: 'set' },
      { name: 'kunci', value: 'lock' },
      { name: 'lepas', value: 'unlock' },
      { name: 'hapus', value: 'clear' },
    ))
  .addStringOption(o => o.setName('teks')
    .setDescription(`Status baru (maks ${MAX_LENGTH} karakter)`)
    .setRequired(false)
    .setMaxLength(MAX_LENGTH))
  .addChannelOption(o => o.setName('channel')
    .setDescription('Channel voice tujuan (default: channel yang kamu masuki)')
    .addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice)
    .setRequired(false));

async function execute(i) {
  if (!i.guildId) {
    return i.reply({ content: 'Gunakan perintah ini di server.', flags: MessageFlags.Ephemeral });
  }
  if (!hasPermission(i.member)) {
    return i.reply({ content: '❌ Butuh izin **Manage Channels** untuk mengubah status channel voice.', flags: MessageFlags.Ephemeral });
  }

  const mode = i.options.getString('mode') || 'set';
  const text = normalizeText(i.options.getString('teks'));
  if (mode === 'set' || mode === 'lock') {
    const invalid = validateText(text);
    if (invalid) return i.reply({ content: invalid, flags: MessageFlags.Ephemeral });
  }

  const channel = i.options.getChannel('channel')
    || await currentVoiceChannel({ guild: i.guild, member: i.member, userId: i.user?.id });
  if (!channel) {
    return i.reply({
      content: '❌ Kamu belum masuk channel voice. Masuk dulu atau isi opsi `channel`.',
      flags: MessageFlags.Ephemeral,
    });
  }
  if (!VOICE_TYPES.has(channel.type)) {
    return i.reply({ content: `❌ **#${channel.name}** bukan channel voice.`, flags: MessageFlags.Ephemeral });
  }

  try {
    const content = await runMode({ mode, rest: i.client.rest, guildId: i.guildId, channel, text });
    return i.reply({ content, flags: MessageFlags.Ephemeral });
  } catch (error) {
    console.error('[VoiceStatus]', error?.message || error);
    return i.reply({ content: describeError(error), flags: MessageFlags.Ephemeral });
  }
}

module.exports = {
  data, execute, handleVoiceStatusCommand,
  parseArgs, validateText, resolveChannel, currentVoiceChannel, applyStatus, hasPermission, describeError, runMode, lockAndApply,
  MAX_LENGTH, CLEAR_WORDS, MODE_WORDS,
};
