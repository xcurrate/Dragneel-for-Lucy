// Command catchlist Pet Tracker: `[prefix]pettrack` / `[prefix]pt` (dpt).
// `dpt` = tampilkan catchlist; `dpt L M` = filter tampilan rank (tanpa mengubah track);
// `dpt set/add/remove` = ubah track yang tersimpan.
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, TextDisplayBuilder, MessageFlags } = require('discord.js');
const { getGuildSettings } = require('../utils/storage');
const storage = require('../utils/petTrackerStorage');
const { RANK_ALIASES, RANK_EMOJI, RANK_TOKENS, normalizeRanks, rankEmoji, rankEmojis } = require('../utils/petRanks');
const { parseRange, rangeLabel } = require('../services/lucyReminder');
const petTracker = require('../services/petTracker');
const { resolveChannel, parseSource, resolveMessage } = require('./messageDump');

const BUTTON_PREFIX = 'pettrack:';
const PAGE_SIZE = 10;
const WIB_OFFSET = 7 * 60 * 60 * 1000;
const COLOR = 0x2b8fd9;

function helpText(prefix) {
  return [
    '🐾 **Pet Tracker** — catat pet yang kamu temukan saat hunt (global, lintas server).',
    `\`${prefix}pt\` — lihat catchlist`,
    `\`${prefix}pt L M\` — filter tampilan rank (tidak mengubah track)`,
    `\`${prefix}pt set L M\` — set (menimpa) track tersimpan`,
    `\`${prefix}pt gems\` / \`${prefix}pt nogems\` — filter with/without gems`,
    `\`${prefix}pt add S\` — tambah rank ke track (tanpa menghapus yang lain)`,
    `\`${prefix}pt remove S\` — hapus rank dari track`,
    `\`${prefix}pt on\` / \`${prefix}pt off\` — aktif/nonaktif`,
    `\`${prefix}pt status\` — lihat konfigurasi`,
    `\`${prefix}pt ping reply|tag\` — notifikasi pet reply saja / mention`,
    `\`${prefix}pt import <link pesan Lucy>\` — masukkan hunt yang terlewat secara manual`,
    `\`${prefix}pt rescan <#channel> <@user|ID> [limit]\` — pulihkan catchlist dari pesan Lucy (admin/developer)`,
    `\`${prefix}pt points\` — lihat poin per rank`,
    `\`${prefix}pt points <rank> <poin>\` — ubah poin rank`,
    `\`${prefix}pt point\` — total poin (bisa sambil reply pesan catch)`,
    `\`${prefix}pt hapus all confirm\` — hapus semua catchlist kamu`,
    `\`${prefix}pt hapus L M\` — hapus catchlist rank Legendary/Mythic`,
    '',
    'Huruf rank: C common, U uncommon, R rare, E epic, M mythic, L legendary, F fabled, S special, H hidden, D distorted, CP cpatreon, P patreon, G gem, N normal.',
  ].join('\n');
}

// Bantuan dalam Components V2 (container + text display) dengan emoji token rank.
function helpPayload(prefix) {
  const token = key => RANK_TOKENS[key] || '';
  const rankLine = [
    `${token('common')} C`, `${token('uncommon')} U`, `${token('rare')} R`, `${token('epic')} E`,
    `${token('mythic')} M`, `${token('legendary')} L`, `${token('fabled')} F`, `${token('special')} S`,
    `${token('hidden')} H`, `${token('distorted')} D`, `${token('cpatreon')} CP`, `${token('patreon')} P`,
    `${token('gem')} G`, '🐾 N',
  ].join(' · ');
  const container = new ContainerBuilder().setAccentColor(COLOR);
  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent([
      '## 🐾 Pet Tracker',
      'Catat pet yang kamu temukan saat hunt (global, lintas server).',
      '',
      '### Command',
      `- \`${prefix}pt\` — lihat catchlist`,
      `- \`${prefix}pt L M\` — filter tampilan rank (tidak mengubah track)`,
      `- \`${prefix}pt set L M\` — set (menimpa) track tersimpan`,
      `- \`${prefix}pt gems\` / \`${prefix}pt nogems\` — filter with/without gems`,
      `- \`${prefix}pt 7d\` — 7 hari terakhir`,
      `- \`${prefix}pt 5 nov\` — tanggal tertentu`,
      `- \`${prefix}pt 10-18 nov\` — rentang tanggal`,
      `- \`${prefix}pt all\` — semua waktu`,
      `- \`${prefix}pt add S\` — tambah rank ke track`,
      `- \`${prefix}pt remove S\` — hapus rank dari track`,
      `- \`${prefix}pt on\` / \`${prefix}pt off\` — aktif/nonaktif`,
      `- \`${prefix}pt status\` — lihat konfigurasi`,
      `- \`${prefix}pt ping reply|tag\` — notifikasi pet reply saja / mention`,
      `- \`${prefix}pt import <link pesan Lucy>\` — masukkan hunt yang terlewat secara manual`,
      `- \`${prefix}pt rescan <#channel> <@user|ID> [limit]\` — pulihkan catchlist dari pesan Lucy`,
      `- \`${prefix}pt points\` — lihat poin per rank`,
      `- \`${prefix}pt points <rank> <poin>\` — ubah poin rank`,
      `- \`${prefix}pt point\` — total poin (bisa sambil reply pesan catch)`,
      `- \`${prefix}pt hapus all confirm\` — hapus semua catchlist kamu`,
      `- \`${prefix}pt hapus L M\` — hapus catchlist rank Legendary/Mythic`,
      `- \`${prefix}pt hapus gems\` — hapus entri gem yang keliru tersimpan`,
    ].join('\n')),
  );
  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(['### Rank', rankLine].join('\n')),
  );
  return { components: [container], flags: MessageFlags.IsComponentsV2 };
}

function statusText(config, specialTokens = {}) {
  return `**Pet Tracker:** ${config.enabled ? 'aktif' : 'nonaktif'}\n**Tracked ranks:** ${rankEmojis(config.ranks, specialTokens) || '-'}`;
}

function wibParts(ms) {
  const date = new Date(ms + WIB_OFFSET);
  return { y: date.getUTCFullYear(), mo: date.getUTCMonth() + 1, d: date.getUTCDate() };
}

function formatDate(ms) {
  const { y, mo, d } = wibParts(ms);
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function startOfDayWib(value) {
  const text = String(value || '').trim().toLowerCase();
  if (['today', 'hariini', 'hari-ini'].includes(text)) {
    const { y, mo, d } = wibParts(Date.now());
    return Date.UTC(y, mo - 1, d) - WIB_OFFSET;
  }
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text) || /^(\d{1,2})-(\d{1,2})-(\d{4})$/.exec(text);
  if (!match) return null;
  let y, mo, d;
  if (match[1].length === 4) { y = +match[1]; mo = +match[2]; d = +match[3]; }
  else { d = +match[1]; mo = +match[2]; y = +match[3]; }
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return Date.UTC(y, mo - 1, d) - WIB_OFFSET;
}

function userIdFromArg(arg) {
  const mention = /^<@!?(\d{17,20})>$/.exec(String(arg || ''));
  if (mention) return mention[1];
  const id = /^(\d{17,20})$/.exec(String(arg || ''));
  return id ? id[1] : null;
}

async function fetchRecentMessages(channel, max = 2000) {
  const out = [];
  let before;
  while (out.length < max) {
    const batch = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) }).catch(() => null);
    if (!batch?.size) break;
    const list = [...batch.values()];
    out.push(...list);
    before = list[list.length - 1].id;
    if (list.length < 100) break;
  }
  return out.sort((a, b) => a.createdTimestamp - b.createdTimestamp);
}

function parseFilters(args) {
  const filters = { ranks: [], rank: null, from: null, to: null, page: 1, gems: undefined };
  for (const arg of args || []) {
    const token = String(arg).toLowerCase();
    if (['gems', 'withgems', 'gem', 'with-gems'].includes(token)) { filters.gems = true; continue; }
    if (['nogems', 'withoutgems', 'nogem', 'without-gems', 'tanpagems'].includes(token)) { filters.gems = false; continue; }
    const match = /^(rank|from|to|page|gems)[:=](.+)$/i.exec(arg);
    if (!match) continue;
    const key = match[1].toLowerCase();
    const value = match[2].trim();
    if (key === 'rank') filters.rank = normalizeRanks([value])[0] || value.toLowerCase();
    else if (key === 'page') filters.page = Math.max(1, parseInt(value, 10) || 1);
    else if (key === 'from') filters.from = startOfDayWib(value);
    else if (key === 'to') {
      const start = startOfDayWib(value);
      if (start != null) filters.to = start + 24 * 60 * 60 * 1000 - 1;
    } else if (key === 'gems') {
      filters.gems = ['with', 'ya', 'true', '1'].includes(value.toLowerCase());
    }
  }
  return filters;
}

// Pisahkan token rank, filter (rank:/from:/to:/page:/gems), dan token tanggal.
function parseCommandArgs(args) {
  const ranks = [];
  const filterArgs = [];
  const dateTokens = [];
  for (const arg of args || []) {
    const token = String(arg).toLowerCase();
    if (['gems', 'withgems', 'gem', 'nogems', 'withoutgems', 'nogem', 'tanpagems'].includes(token)) {
      filterArgs.push(arg);
      continue;
    }
    if (/^(rank|from|to|page|gems)[:=]/i.test(arg)) {
      filterArgs.push(arg);
      continue;
    }
    const asRank = normalizeRanks([arg]);
    const isShortRank = asRank.length && /^[a-z]{1,2}$/i.test(arg);
    const isRankWord = asRank.length && Boolean(RANK_ALIASES[token]);
    if (isShortRank || isRankWord) {
      if (!ranks.includes(asRank[0])) ranks.push(asRank[0]);
      continue;
    }
    dateTokens.push(arg);
  }
  return { ranks, filterArgs, dateTokens };
}

// Tanggal gaya leaderboard: 7d, 5 nov, 10-18 nov, today, all.
function parseDateRange(tokens) {
  const text = (tokens || []).join(' ').trim();
  if (!text) return null;
  const range = parseRange(text);
  if (range.type === 'invalid') return { invalid: text };
  if (range.type === 'alltime') return { from: null, to: null, label: rangeLabel(range) };
  const fromKey = range.from || range.date;
  const toKey = range.to || range.date || range.from;
  const from = startOfDayWib(fromKey);
  const to = startOfDayWib(toKey);
  if (from == null || to == null) return { invalid: text };
  return { from, to: to + 24 * 60 * 60 * 1000 - 1, label: rangeLabel(range) };
}

function filterLabel(filters, specialTokens = {}) {
  let rankPart;
  if (filters.ranks && filters.ranks.length) rankPart = `rank=${filters.ranks.map(rank => rankEmoji(rank, specialTokens)).join(' ')}`;
  else if (filters.rank) rankPart = `rank=${rankEmoji(filters.rank, specialTokens)}`;
  else rankPart = 'semua rank';
  const gemPart = filters.gems === true ? 'gems=with 💎' : filters.gems === false ? 'gems=without 🎯' : 'gems=semua';
  const datePart = filters.rangeLabel
    ? filters.rangeLabel
    : `${filters.from != null ? 'dari ' + formatDate(filters.from) : 'awal'}, ${filters.to != null ? 'sampai ' + formatDate(filters.to) : 'sekarang'}`;
  return [rankPart, gemPart, datePart].join(', ');
}

function buttonId(page, filters) {
  const rankParam = filters.ranks && filters.ranks.length ? filters.ranks.join(',') : (filters.rank || '-');
  const from = filters.from != null ? String(filters.from) : '-';
  const to = filters.to != null ? String(filters.to) : '-';
  const gemParam = filters.gems === true ? '1' : filters.gems === false ? '0' : '-';
  return BUTTON_PREFIX + page + ':' + rankParam + ':' + from + ':' + to + ':' + gemParam;
}

function buildView({ userId, displayName, avatar, filters, prefix }) {
  const config = storage.getConfig(userId);
  const specialTokens = storage.rankEmojiMap();
  const pointMap = storage.getPoints(userId);
  const query = { ranks: filters.ranks, rank: filters.rank, gems: filters.gems, from: filters.from, to: filters.to };
  const total = storage.countFinds(userId, query);
  const totalPoints = storage.sumPoints(userId, query);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(Math.max(1, Number(filters.page) || 1), pages);
  const offset = (page - 1) * PAGE_SIZE;
  const { rows } = storage.listFinds(userId, { ...query, limit: PAGE_SIZE, offset });
  let description = rows.length
    ? rows.map((row, index) => {
      const n = offset + index + 1;
      const url = `https://discord.com/channels/${row.guild_id}/${row.channel_id}/${row.message_id}`;
      const rankToken = row.rank_emoji || rankEmoji(row.rank, specialTokens);
      const gemIcon = row.with_gems ? '💎' : '🎯';
      const point = pointMap[row.rank] || 0;
      return `**(${n})** ${row.emoji} ${rankToken} ${gemIcon} — ${url} on <t:${Math.floor(row.found_at / 1000)}:s> • **+${point}**`;
    }).join('\n')
    : '_Belum ada catch._';
  if (!config.enabled || !config.ranks.length) {
    description += `\n\n_Tracker nonaktif. Atur rank dulu: \`${prefix || 'd'}pt set L M\`_`;
  }
  const embed = new EmbedBuilder()
    .setAuthor({ name: `${displayName || 'User'}'s catchlist`, iconURL: avatar || undefined })
    .setColor(COLOR)
    .setDescription(description)
    .addFields({
      name: 'Settings',
      value: [
        `**Tracked ranks:** ${rankEmojis(config.ranks, specialTokens) || '-'}`,
        `**Filters:** ${filterLabel(filters, specialTokens)}`,
        `**Total:** ${total} entri`,
        `**Total poin:** ${totalPoints.toLocaleString('id-ID')} (halaman ini: ${rows.reduce((sum, row) => sum + (pointMap[row.rank] || 0), 0).toLocaleString('id-ID')})`,
      ].join('\n'),
    })
    .setFooter({ text: `Page ${page}/${pages} (${total} entri) · 💎 gems · 🎯 no gems` });
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(buttonId(page - 1, filters))
      .setEmoji('◀️').setLabel('Prev').setStyle(ButtonStyle.Secondary)
      .setDisabled(page <= 1),
    new ButtonBuilder()
      .setCustomId(buttonId(page + 1, filters))
      .setEmoji('▶️').setLabel('Next').setStyle(ButtonStyle.Secondary)
      .setDisabled(page >= pages),
  );
  return { embed, components: [row] };
}

function renderView(message, prefix, filters) {
  const displayName = message.member?.displayName || message.author?.username || 'User';
  const avatar = typeof message.author?.displayAvatarURL === 'function' ? message.author.displayAvatarURL() : undefined;
  return buildView({ userId: message.author.id, displayName, avatar, filters, prefix });
}

async function handlePetTrackCommand(message, args, prefix, deps = {}) {
  const send = deps.send || ((m, payload) => m.reply({ ...payload, allowedMentions: { repliedUser: false, parse: [] } }));
  const userId = message.author.id;
  const sub = (args[0] || '').toLowerCase();
  const rawSub = String(deps.rawSub || '').toLowerCase();

  if (['help', 'bantuan', '?'].includes(sub)) return send(message, helpPayload(prefix));

  if (['status', 'info'].includes(sub)) {
    return send(message, { content: statusText(storage.getConfig(userId), storage.rankEmojiMap()) });
  }

  if (['ping', 'notif', 'notifikasi'].includes(sub)) {
    const mode = (args[1] || '').toLowerCase();
    const config = storage.getConfig(userId);
    if (['reply', 'balas', 'off', 'tanpa'].includes(mode)) {
      storage.setConfig(userId, { ...config, pingMode: 'reply' });
      return send(message, { content: '✅ Notifikasi pet sekarang **reply saja** (tanpa ping).' });
    }
    if (['tag', 'ping', 'on', 'mention'].includes(mode)) {
      storage.setConfig(userId, { ...config, pingMode: 'tag' });
      return send(message, { content: '✅ Notifikasi pet akan **mention** kamu.' });
    }
    return send(message, { content: `Notifikasi pet: **${config.pingMode === 'tag' ? 'mention' : 'reply saja'}**.\nUbah: \`${prefix}pt ping reply|tag\`` });
  }

  if (['import', 'manual', 'link', 'tambahlink'].includes(sub)) {
    const source = parseSource([args[1]]);
    if (!source || source.type !== 'link') {
      return send(message, { content: `Format: \`${prefix}pt import <link pesan Lucy>\`\nContoh: \`${prefix}pt import https://discord.com/channels/123/456/789\`` });
    }
    const config = storage.getConfig(userId);
    if (!config.enabled || !config.ranks.length) {
      return send(message, { content: `⚠️ Tracker belum aktif. Atur rank dulu, misalnya: \`${prefix}pt set CP P\`` });
    }
    const sourceMessage = await resolveMessage(message, source);
    if (!sourceMessage) {
      return send(message, { content: '❌ Pesan tidak bisa diambil. Pastikan bot bisa melihat channel tersebut dan link masih valid.' });
    }
    if (sourceMessage.author?.id !== petTracker.LUCY_BOT_ID) {
      return send(message, { content: '❌ Link itu bukan pesan hasil hunt dari Lucy.' });
    }
    const caught = petTracker.parseCatch(sourceMessage);
    const finds = caught ? [caught] : petTracker.parseFinds(sourceMessage);
    if (!finds?.length) {
      return send(message, { content: '❌ Pesan Lucy ditemukan, tetapi format hasil hunt tidak terbaca.' });
    }
    const tracked = finds.filter(find => config.ranks.includes(find.rank));
    if (!tracked.length) {
      return send(message, { content: `ℹ️ Hunt terbaca (${finds.length} pet), tetapi tidak ada yang termasuk rank yang sedang di-track: ${rankEmojis(config.ranks, storage.rankEmojiMap())}` });
    }
    const recorded = storage.recordFinds({
      userId,
      guildId: sourceMessage.guildId || source.guildId,
      channelId: sourceMessage.channelId || source.channelId,
      messageId: sourceMessage.id || source.messageId,
      foundAt: Number(sourceMessage.createdTimestamp) || Date.now(),
      withGems: /diperkuat oleh/i.test(sourceMessage.content || ''),
      finds: tracked,
    });
    const duplicate = tracked.length - recorded;
    return send(message, { content: `✅ Hunt berhasil diimpor: **${recorded}** pet dicatat${duplicate ? `, ${duplicate} sudah ada` : ''}.` });
  }

  if (['points', 'poin'].includes(sub)) {
    const action = (args[1] || '').toLowerCase();
    if (['reset', 'clear', 'kosong'].includes(action)) {
      storage.resetPoints(userId);
      return send(message, { content: '✅ Poin rank direset ke bawaan.' });
    }
    const rank = normalizeRanks([args[1]])[0];
    const value = Number(args[2]);
    if (rank && Number.isFinite(value) && value >= 0) {
      storage.setPoints(userId, { [rank]: Math.floor(value) });
      return send(message, { content: `✅ Poin **${rankEmoji(rank, storage.rankEmojiMap())} ${rank}** = ${Math.floor(value)}.` });
    }
    const points = storage.getPoints(userId);
    const lines = Object.entries(points)
      .filter(([, pointValue]) => pointValue > 0)
      .map(([rankKey, pointValue]) => `${rankEmoji(rankKey, storage.rankEmojiMap())} ${rankKey}: **${pointValue}**`)
      .join('\n');
    return send(message, { content: `**Poin per rank:**\n${lines || '-'}\n\nUbah: \`${prefix}pt points <rank> <poin>\` • Reset: \`${prefix}pt points reset\`` });
  }

  if (sub === 'rescan') {
    if (!deps.admin) return send(message, { content: '⛔ Rescan hanya untuk admin/developer.' });
    const channelArg = args[1];
    const userArg = args[2];
    const limit = Math.max(100, Math.min(5000, Number(args[3]) || 2000));
    const targetId = userIdFromArg(userArg);
    if (!channelArg || !targetId) {
      return send(message, { content: `Format: \`${prefix}pt rescan <#channel> <@user|ID> [limit]\`` });
    }
    const channel = await resolveChannel(message, channelArg);
    if (!channel?.messages?.fetch) return send(message, { content: 'Channel tidak ditemukan.' });
    const config = storage.getConfig(targetId);
    if (!config.enabled || !config.ranks.length) {
      return send(message, { content: 'User itu belum mengaktifkan tracker / belum punya tracked rank.' });
    }
    const messages = await fetchRecentMessages(channel, limit);
    let recorded = 0;
    let skipped = 0;
    for (const msg of messages) {
      if (msg.author?.id !== petTracker.LUCY_BOT_ID) continue;
      const caught = petTracker.parseCatch(msg);
      const finds = caught ? [caught] : petTracker.parseFinds(msg);
      if (!finds || !finds.length) continue;
      const tracked = finds.filter(find => config.ranks.includes(find.rank));
      if (!tracked.length) { skipped += finds.length; continue; }
      recorded += storage.recordFinds({
        userId: targetId,
        guildId: message.guildId,
        channelId: channel.id,
        messageId: msg.id,
        foundAt: msg.createdTimestamp,
        withGems: /diperkuat oleh/i.test(msg.content || ''),
        finds: tracked,
      });
      skipped += finds.length - tracked.length;
    }
    return send(message, { content: `✅ Rescan selesai: **${recorded}** finds dicatat, ${skipped} dilewati (rank tidak di-track).` });
  }

  if (['point', 'hitung'].includes(sub)) {
    const refId = message.reference?.messageId;
    if (refId) {
      const ref = await message.channel?.messages?.fetch?.(refId).catch(() => null);
      const lucyId = ref?.reference?.messageId || ref?.id;
      const find = lucyId ? storage.findByMessage(userId, lucyId) : null;
      if (find) {
        const value = storage.getPoints(userId)[find.rank] || 0;
        return send(message, { content: `**${find.pet_name}** (${find.rank}) = **+${value} poin**.` });
      }
    }
    const totalPoints = storage.sumPoints(userId, {});
    return send(message, { content: `**Total poin catchlist:** ${totalPoints.toLocaleString('id-ID')}` });
  }

  // Admin/developer saja — sengaja tidak ditampilkan di bantuan publik.
  if (sub === 'reset') {
    if (!deps.admin) return send(message, { content: '⛔ Hanya admin server atau developer yang bisa reset semua user.' });
    if ((args[1] || '').toLowerCase() !== 'all' || (args[2] || '').toLowerCase() !== 'confirm') {
      return send(message, { content: `⚠️ Jalankan \`${prefix}pt reset all confirm\` untuk menghapus data SEMUA user.` });
    }
    const removed = storage.clearAll();
    return send(message, { content: `🗑️ Semua catchlist dihapus (${removed} entri, semua user).` });
  }

  if (['on', 'off', 'clear', 'kosong'].includes(sub)) {
    const config = storage.getConfig(userId);
    if (sub === 'on' && !config.ranks.length) {
      return send(message, { content: `⚠️ Belum ada rank di-track. Set dulu: \`${prefix}pt L M\`` });
    }
    const enabled = sub === 'on';
    const ranks = ['clear', 'kosong'].includes(sub) ? [] : config.ranks;
    const saved = storage.setConfig(userId, { enabled: enabled && ranks.length > 0, ranks });
    return send(message, { content: statusText(saved, storage.rankEmojiMap()) });
  }

  if (['add', 'tambah'].includes(sub)) {
    const input = normalizeRanks(args.slice(1));
    if (!input.length) return send(message, { content: `Format: \`${prefix}pt add L M\`` });
    const config = storage.getConfig(userId);
    const ranks = [...new Set([...config.ranks, ...input])];
    const saved = storage.setConfig(userId, { enabled: ranks.length > 0, ranks });
    return send(message, { content: statusText(saved, storage.rankEmojiMap()) });
  }

  if (['set', 'atur', 'track'].includes(sub)) {
    const input = normalizeRanks(args.slice(1));
    if (!input.length) return send(message, { content: `Format: \`${prefix}pt set L M\`` });
    const saved = storage.setConfig(userId, { enabled: true, ranks: input });
    return send(message, { content: statusText(saved, storage.rankEmojiMap()) });
  }

  if (['remove', 'unset'].includes(sub)) {
    const input = normalizeRanks(args.slice(1));
    if (!input.length) return send(message, { content: `Format: \`${prefix}pt remove L M\`` });
    const config = storage.getConfig(userId);
    const ranks = config.ranks.filter(rank => !input.includes(rank));
    const saved = storage.setConfig(userId, { enabled: ranks.length > 0, ranks });
    return send(message, { content: statusText(saved, storage.rankEmojiMap()) });
  }

  if (['hapus', 'delete', 'del'].includes(sub)) {
    const rest = args.slice(1);
    if (['gems', 'gem'].includes((rest[0] || '').toLowerCase())) {
      const removed = storage.deleteGemFinds(userId);
      return send(message, { content: `🗑️ Entri gem yang keliru tersimpan dihapus (${removed} entri).` });
    }
    if ((rest[0] || '').toLowerCase() === 'all') {
      if ((rest[1] || '').toLowerCase() !== 'confirm') {
        return send(message, { content: `⚠️ Ini akan menghapus **semua** catchlist kamu. Jalankan \`${prefix}pt hapus all confirm\` untuk lanjut.` });
      }
      const removed = storage.deleteFinds(userId, null);
      return send(message, { content: `🗑️ Catchlist kamu dihapus (${removed} entri).` });
    }
    const ranks = normalizeRanks(rest);
    if (!ranks.length) return send(message, { content: `Format: \`${prefix}pt hapus L M\` atau \`${prefix}pt hapus all confirm\`` });
    const removed = storage.deleteFinds(userId, ranks);
    return send(message, { content: `🗑️ Catchlist rank ${rankEmojis(ranks, storage.rankEmojiMap())} dihapus (${removed} entri).` });
  }

  // Filter/rank/tanggal: `dpt L M`, `dpt gems`, `dpt 7d`, `dpt 5 nov`, `dpt 10-18 nov`, `dpt all`.
  const { ranks, filterArgs, dateTokens } = parseCommandArgs(args);
  const dateRange = parseDateRange(dateTokens);
  if (dateRange && dateRange.invalid) {
    return send(message, { content: `⚠️ Tanggal tidak dikenali: \`${dateRange.invalid}\`. Contoh: \`${prefix}pt 7d\`, \`${prefix}pt 5 nov\`, \`${prefix}pt 10-18 nov\`, \`${prefix}pt all\`.` });
  }
  const filters = parseFilters(filterArgs);
  const hasFilter = ranks.length || filters.gems !== undefined || filters.rank || filters.from != null || filters.to != null || filters.page > 1 || Boolean(dateRange);
  if (hasFilter) {
    const viewFilters = {
      ...filters,
      ranks: ranks.length ? ranks : filters.ranks,
      from: filters.from != null ? filters.from : (dateRange ? dateRange.from : null),
      to: filters.to != null ? filters.to : (dateRange ? dateRange.to : null),
      rangeLabel: dateRange ? dateRange.label : undefined,
    };
    const { embed, components } = renderView(message, prefix, viewFilters);
    return send(message, { embeds: [embed], components });
  }

  if (!sub) {
    if (['pt', 'dpt'].includes(rawSub)) {
      const { embed, components } = renderView(message, prefix, { page: 1 });
      return send(message, { embeds: [embed], components });
    }
    return send(message, helpPayload(prefix));
  }

  return send(message, helpPayload(prefix));
}

function isButton(customId) {
  return typeof customId === 'string' && customId.startsWith(BUTTON_PREFIX);
}

async function handleButton(interaction) {
  if (!isButton(interaction?.customId)) return false;
  const parts = interaction.customId.split(':');
  const rankParam = parts[2] && parts[2] !== '-' ? parts[2] : '';
  const filters = {
    page: Math.max(1, parseInt(parts[1], 10) || 1),
    ranks: rankParam ? rankParam.split(',').filter(Boolean) : [],
    rank: null,
    from: parts[3] && parts[3] !== '-' ? Number(parts[3]) : null,
    to: parts[4] && parts[4] !== '-' ? Number(parts[4]) : null,
    gems: parts[5] === '1' ? true : parts[5] === '0' ? false : undefined,
  };
  const displayName = interaction.member?.displayName || interaction.user?.username || 'User';
  const avatar = typeof interaction.user?.displayAvatarURL === 'function' ? interaction.user.displayAvatarURL() : undefined;
  const prefix = getGuildSettings(interaction.guildId).prefix;
  const { embed, components } = buildView({ userId: interaction.user.id, displayName, avatar, filters, prefix });
  await interaction.update({ embeds: [embed], components });
  return true;
}

module.exports = {
  handlePetTrackCommand, handleButton, isButton, buildView, normalizeRanks, rankEmojis,
  parseFilters, startOfDayWib, formatDate, helpText, helpPayload, statusText, BUTTON_PREFIX, RANK_EMOJI, RANK_ALIASES,
  fetchRecentMessages, userIdFromArg,
};
