// `d snipe [@user] [#channel] [--limit N]` — cari siapa yang terakhir men-tag
// seseorang di sebuah channel. Pemindaian dilakukan mundur per 100 pesan
// (batas API) sampai ketemu atau mencapai batas jumlah pesan.
const {
  SlashCommandBuilder, EmbedBuilder, MessageFlags, PermissionFlagsBits,
} = require('discord.js');
const { resolveChannel } = require('./messageDump');
const { appEmoji } = require('../services/appEmoji');

const PAGE_SIZE = 100;
const DEFAULT_SCAN = 500;
const MAX_SCAN = 2000;
const CONTENT_LIMIT = 900;
const COLOR = 0x5865F2;
// Ikon memakai emoji aplikasi bot; fallback unicode menjaga tampilan kalau
// unggahan emoji gagal.
const label = (key, text, fallback) => appEmoji.label(key, text, fallback);
const icon = (key, fallback) => appEmoji.emoji(key, fallback);

function normalizeText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

// Argumen: `[@user|ID] [#channel|ID] [--limit N|-n N]`, urutan bebas.
function parseArgs(args = []) {
  let userId = '';
  let channelArg = '';
  let maxScan = DEFAULT_SCAN;
  const parts = args.map(value => String(value));
  for (let i = 0; i < parts.length; i++) {
    const text = parts[i];
    const limitFlag = /^--?(?:limit|n|jumlah)$/i.test(text);
    if (limitFlag) {
      const value = Number(parts[i + 1]);
      if (Number.isFinite(value) && value > 0) {
        maxScan = Math.min(MAX_SCAN, Math.max(PAGE_SIZE, Math.floor(value)));
        i++;
      }
      continue;
    }
    const user = /^<@!?(\d{17,20})>$/.exec(text);
    if (user) { userId = user[1]; continue; }
    const channel = /^<#(\d{17,20})>$/.exec(text);
    if (channel) { channelArg = channel[1]; continue; }
    if (/^\d{17,20}$/.test(text)) { userId = text; continue; }
    if (text.startsWith('#')) { channelArg = text; continue; }
  }
  return { userId, channelArg, maxScan };
}

function mentionsUser(message, targetId) {
  if (!targetId) return false;
  const users = message?.mentions?.users;
  if (users?.has?.(targetId)) return true;
  return false;
}

function batchList(batch) {
  if (!batch) return [];
  const values = typeof batch.values === 'function' ? [...batch.values()] : Object.values(batch);
  return values.sort((a, b) => (b.createdTimestamp || 0) - (a.createdTimestamp || 0));
}

// `position` = urutan pesan terhitung dari yang paling baru (1 = paling baru).
async function findLastMention({ channel, targetId, maxScan = DEFAULT_SCAN }) {
  let before;
  let scanned = 0;
  let matches = 0;
  let found = null;
  while (scanned < maxScan) {
    const limit = Math.min(PAGE_SIZE, maxScan - scanned);
    const query = before ? { limit, before } : { limit };
    const batch = await channel.messages.fetch(query).catch(() => null);
    const list = batchList(batch);
    if (!list.length) break;
    for (const message of list) {
      scanned++;
      if (!mentionsUser(message, targetId)) continue;
      matches++;
      if (!found) found = { message, position: scanned };
    }
    if (found || list.length < limit) break;
    before = list[list.length - 1].id;
  }
  return { message: found?.message || null, position: found?.position || 0, scanned, matches };
}

function truncate(text, limit = CONTENT_LIMIT) {
  const value = normalizeText(text);
  if (value.length <= limit) return value;
  return value.slice(0, limit - 1) + '…';
}

function jumpLink(guildId, channelId, messageId) {
  return `https://discord.com/channels/${guildId}/${channelId}/${messageId}`;
}

function buildEmbed({ target, found, scanned, matches, maxScan, guildId }) {
  const { message, position } = found;
  const channelId = message.channelId || message.channel?.id;
  const authorId = message.author?.id;
  const timestamp = Math.floor((message.createdTimestamp || Date.now()) / 1000);
  const body = truncate(message.content) || '*(tanpa teks — mungkin hanya embed atau lampiran)*';
  const name = target?.username || target?.tag || target?.id || 'pengguna';
  const embed = new EmbedBuilder()
    .setColor(COLOR)
    .setTitle(label('ui_chat', 'Mention terakhir', '💬'))
    .setDescription(body)
    .setURL(jumpLink(guildId, channelId, message.id))
    .addFields(
      { name: label('ui_user', 'Men-tag', '👤'), value: `<@${authorId}>`, inline: true },
      { name: label('ui_target', 'Sasaran', '🎯'), value: `<@${target?.id || 'unknown'}>`, inline: true },
      { name: label('ui_note', 'Channel', '📍'), value: `<#${channelId}>`, inline: true },
      { name: label('chess_clock', 'Waktu', '🕒'), value: `<t:${timestamp}:R> · <t:${timestamp}:f>`, inline: false },
      { name: label('ui_chart', 'Posisi', '📊'), value: `Pesan ke-${position} dari yang terbaru (${scanned} pesan dipindai)`, inline: false },
      { name: label('ui_refresh', 'Total', '🔁'), value: `${matches} mention dalam ${scanned} pesan terakhir`, inline: false },
    )
    .setFooter({ text: `Batas pemindaian: ${maxScan} pesan · ${name}` });
  if (message.author?.displayAvatarURL) embed.setThumbnail(message.author.displayAvatarURL());
  return embed;
}

async function resolveTarget(message, userId) {
  const id = userId || message.author?.id;
  const cached = message.client?.users?.cache?.get?.(id);
  if (cached) return cached;
  const fetched = await message.client?.users?.fetch?.(id).catch(() => null);
  return fetched || { id, username: id };
}

function canReadHistory(channel, client) {
  const permissions = channel?.permissionsFor?.(client?.user);
  if (!permissions?.has) return true;
  return permissions.has(PermissionFlagsBits.ReadMessageHistory);
}

async function handleSnipeCommand(message, args = [], prefix = 'd', deps = {}) {
  const send = deps.send || (payload => message.reply(payload));
  const sendEmbed = deps.sendEmbed || (embed => send({ embeds: [embed] }));
  if (!message.guildId || message.author?.bot) return null;

  const parsed = parseArgs(args);
  let channel = message.channel;
  if (parsed.channelArg) {
    channel = await resolveChannel(message, parsed.channelArg);
    if (!channel) {
      return send({ content: `${icon('ui_no', '❌')} Channel tidak ditemukan. Pakai \`#channel\`, \`<#ID>\`, atau ID.` });
    }
  }
  if (!channel?.isTextBased?.()) {
    return send({ content: `${icon('ui_no', '❌')} Itu bukan channel teks.` });
  }
  if (!canReadHistory(channel, message.client)) {
    return send({ content: `${icon('ui_no', '❌')} Bot tidak punya izin **Read Message History** di channel itu.` });
  }

  const target = await resolveTarget(message, parsed.userId);
  const result = await findLastMention({ channel, targetId: target.id, maxScan: parsed.maxScan });
  if (!result.message) {
    return send({
      content: `${icon('ui_warn', '🔍')} Tidak ada mention untuk <@${target.id}> dalam ${result.scanned} pesan terakhir di <#${channel.id}>. Coba naikkan batas: \`${prefix} snipe <@${target.id}> --limit 2000\`.`,
    });
  }
  const embed = buildEmbed({
    target, found: { message: result.message, position: result.position },
    scanned: result.scanned, matches: result.matches, maxScan: parsed.maxScan, guildId: message.guildId,
  });
  return sendEmbed(embed);
}

const data = new SlashCommandBuilder()
  .setName('snipe')
  .setDescription('Cari siapa yang terakhir men-tag seseorang di sebuah channel')
  .addUserOption(o => o.setName('user')
    .setDescription('Siapa yang dicari (default: kamu sendiri)')
    .setRequired(false))
  .addChannelOption(o => o.setName('channel')
    .setDescription('Channel yang dipindai (default: channel ini)')
    .setRequired(false))
  .addIntegerOption(o => o.setName('jumlah')
    .setDescription(`Batas pesan yang dipindai (default ${DEFAULT_SCAN}, maks ${MAX_SCAN})`)
    .setMinValue(PAGE_SIZE)
    .setMaxValue(MAX_SCAN)
    .setRequired(false));

async function execute(i) {
  if (!i.guildId) {
    return i.reply({ content: 'Gunakan perintah ini di server.', flags: MessageFlags.Ephemeral });
  }
  const target = i.options.getUser('user') || i.user;
  const channel = i.options.getChannel('channel') || i.channel;
  const maxScan = i.options.getInteger('jumlah') || DEFAULT_SCAN;
  if (!channel?.isTextBased?.()) {
    return i.reply({ content: `${icon('ui_no', '❌')} Itu bukan channel teks.`, flags: MessageFlags.Ephemeral });
  }
  if (!canReadHistory(channel, i.client)) {
    return i.reply({ content: `${icon('ui_no', '❌')} Bot tidak punya izin **Read Message History** di channel itu.`, flags: MessageFlags.Ephemeral });
  }

  const result = await findLastMention({ channel, targetId: target.id, maxScan });
  if (!result.message) {
    return i.reply({
      content: `${icon('ui_warn', '🔍')} Tidak ada mention untuk <@${target.id}> dalam ${result.scanned} pesan terakhir di <#${channel.id}>.`,
      flags: MessageFlags.Ephemeral,
    });
  }
  const embed = buildEmbed({
    target, found: { message: result.message, position: result.position },
    scanned: result.scanned, matches: result.matches, maxScan, guildId: i.guildId,
  });
  return i.reply({ embeds: [embed] });
}

module.exports = {
  data, execute, handleSnipeCommand,
  parseArgs, mentionsUser, findLastMention, buildEmbed, truncate,
  DEFAULT_SCAN, MAX_SCAN, PAGE_SIZE,
};
