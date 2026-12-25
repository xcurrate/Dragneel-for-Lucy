// Status channel voice: `d vcstatus <teks>` dan `/vcstatus`.
// discord.js 14.27 belum membungkus endpoint ini, jadi route REST-nya
// dipanggil langsung: PUT /channels/{id}/voice-status (status null = hapus).
const {
  SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags, Routes,
} = require('discord.js');

const MAX_LENGTH = 500;
const VOICE_TYPES = new Set([ChannelType.GuildVoice, ChannelType.GuildStageVoice]);
const CLEAR_WORDS = new Set(['clear', 'hapus', 'reset', 'kosongkan', 'off', '-', '—']);
const MANAGE_PERMS = [PermissionFlagsBits.ManageChannels, PermissionFlagsBits.SetVoiceChannelStatus]
  .filter(perm => perm !== undefined);

function normalizeText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

// Argumen: `[#channel|ID] <teks...>` atau `[#channel|ID] hapus`.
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
  const text = normalizeText(parts.join(' '));
  const clear = CLEAR_WORDS.has(text.toLowerCase());
  return { channelId, text: clear ? '' : text, clear };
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

// Tanpa argumen channel, status dipasang ke channel voice yang sedang dimasuki.
async function resolveChannel({ guild, member, channelId }) {
  if (channelId) {
    const channel = guild?.channels?.cache?.get(channelId)
      || await guild?.channels?.fetch?.(channelId).catch(() => null);
    if (!channel) return { error: '❌ Channel tidak ditemukan di server ini.' };
    if (!VOICE_TYPES.has(channel.type)) return { error: `❌ **#${channel.name}** bukan channel voice.` };
    return { channel };
  }
  const current = member?.voice?.channel;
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

async function handleVoiceStatusCommand(message, args = [], prefix = 'd', deps = {}) {
  const send = deps.send || ((payload) => message.reply(payload));
  const isDeveloper = deps.isDeveloper || (() => false);
  if (!message.guildId || message.author?.bot) return null;
  if (!hasPermission(message.member) && !isDeveloper(message)) {
    return send({ content: '❌ Butuh izin **Manage Channels** (atau developer bot) untuk mengubah status channel voice.' });
  }

  const parsed = parseArgs(args);
  const invalid = parsed.clear ? '' : validateText(parsed.text);
  if (invalid) return send({ content: invalid });

  const target = await resolveChannel({ guild: message.guild, member: message.member, channelId: parsed.channelId });
  if (target.error) return send({ content: target.error });

  try {
    await applyStatus(message.client.rest, target.channel.id, parsed.text);
  } catch (error) {
    console.error('[VoiceStatus]', error?.message || error);
    return send({ content: describeError(error) });
  }
  return send({ content: successText(target.channel, parsed.text) });
}

const data = new SlashCommandBuilder()
  .setName('vcstatus')
  .setDescription('Atur atau hapus status channel voice')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
  .addStringOption(o => o.setName('teks')
    .setDescription(`Status baru (maks ${MAX_LENGTH} karakter), atau "hapus" untuk menghapus`)
    .setRequired(true)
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

  const raw = normalizeText(i.options.getString('teks'));
  const clear = CLEAR_WORDS.has(raw.toLowerCase());
  const invalid = clear ? '' : validateText(raw);
  if (invalid) return i.reply({ content: invalid, flags: MessageFlags.Ephemeral });

  const channel = i.options.getChannel('channel') || i.member?.voice?.channel || null;
  if (!channel) {
    return i.reply({
      content: '❌ Kamu belum masuk channel voice. Masuk dulu atau isi opsi `channel`.',
      flags: MessageFlags.Ephemeral,
    });
  }
  if (!VOICE_TYPES.has(channel.type)) {
    return i.reply({ content: `❌ **#${channel.name}** bukan channel voice.`, flags: MessageFlags.Ephemeral });
  }

  const text = clear ? '' : raw;
  try {
    await applyStatus(i.client.rest, channel.id, text);
  } catch (error) {
    console.error('[VoiceStatus]', error?.message || error);
    return i.reply({ content: describeError(error), flags: MessageFlags.Ephemeral });
  }
  return i.reply({ content: successText(channel, text), flags: MessageFlags.Ephemeral });
}

module.exports = {
  data, execute, handleVoiceStatusCommand,
  parseArgs, validateText, resolveChannel, applyStatus, hasPermission, describeError,
  MAX_LENGTH, CLEAR_WORDS,
};
