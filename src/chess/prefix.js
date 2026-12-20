// Perintah prefix Dragneel Chess: `<prefix> chess ...`.
//
// Semua langkah bisa dilakukan tanpa slash command: mulai PvP/PvE, jalan dengan
// koordinat, jawab tantangan, sampai lihat profil. Tombol pada pesan papan tetap
// berfungsi karena customId-nya sama dengan alur slash.

const { EmbedBuilder } = require('discord.js');
const { DEFAULT_TIME_MODE, LEADERBOARD_SIZE, resolveTimeMode } = require('./config');
const { appEmoji } = require('../services/appEmoji');
const NO = appEmoji.emoji('ui_no', '❌');
const OK = appEmoji.emoji('ui_ok', '✅');
const PAWN = appEmoji.emoji('chess_pawn', '♟️');
const SWORDS = appEmoji.emoji('chess_swords', '⚔️');
const FLAG = appEmoji.emoji('chess_flag', '🏳️');
const DRAW = appEmoji.emoji('chess_draw', '🤝');
const BOT = appEmoji.emoji('chess_bot', '🤖');
const CHART = appEmoji.emoji('ui_chart', '📊');
const ai = require('./ai');
const components = require('./components');
const database = require('./database');
const interactions = require('./interactions');
const manager = require('./manager');
const profileCard = require('./profileCard');
const ranking = require('./ranking');
const utils = require('./utils');

const COLOR_WORDS = {
  putih: 'white', white: 'white', w: 'white', p: 'white',
  hitam: 'black', black: 'black', b: 'black', h: 'black',
  acak: 'random', random: 'random', r: 'random', randomize: 'random',
};

const DIFFICULTY_WORDS = {
  mudah: 'easy', easy: 'easy', e: 'easy', pemula: 'easy',
  sedang: 'medium', medium: 'medium', normal: 'medium', m: 'medium',
  sulit: 'hard', hard: 'hard', h: 'hard', susah: 'hard',
};

function parseColor(value) {
  return COLOR_WORDS[String(value || '').toLowerCase()] || null;
}

function parseDifficulty(value) {
  return DIFFICULTY_WORDS[String(value || '').toLowerCase()] || null;
}

function parseTimeMode(args) {
  for (const arg of args) {
    const mode = resolveTimeMode(arg);
    if (mode) return mode;
  }
  return null;
}

function isMentionToken(value) {
  return /^<@!?\d{17,20}>$/.test(String(value)) || /^\d{17,20}$/.test(String(value));
}

function mentionedUser(message) {
  return message.mentions?.users?.first?.() || null;
}

function usagePayload(prefix) {
  const p = prefix + ' chess';
  const embed = new EmbedBuilder()
    .setColor(components.COLOR.active)
    .setTitle(PAWN + ' Dragneel Chess · Bantuan')
    .setDescription('Catur PvP dan PvE langsung dari chat. Tombol di pesan papan juga bisa dipakai.')
    .addFields(
      {
        name: SWORDS + ' Mulai',
        value: [
          '`' + p + ' play @lawan [putih|hitam|acak] [10+0|bebas]`',
          '`' + p + ' ai <mudah|sedang|sulit> [putih|hitam] [10+0|bebas]`',
          '`bebas` = tanpa batas waktu, `10+0` = 10 menit per pemain (default)',
          '`' + p + ' accept` / `' + p + ' decline` — jawab tantangan masuk',
        ].join('\n'),
      },
      {
        name: PAWN + ' Saat bermain',
        value: [
          '`' + p + ' move e2e4` atau `' + p + ' move Qf5` — jalan (promosi: `e7e8q`)',
          '`' + p + ' board` — kirim ulang papan di channel ini',
          '`' + p + ' fen` — salin FEN posisi sekarang',
          '`' + p + ' draw` / `' + p + ' draw accept|decline`',
          '`' + p + ' resign` — menyerah',
        ].join('\n'),
      },
      {
        name: CHART + ' Statistik',
        value: [
          '`' + p + ' profile [@user]`',
          '`' + p + ' lb` — leaderboard global',
          '`' + p + ' history [@user]`',
        ].join('\n'),
      },
    )
    .setFooter({ text: 'Jam 10+0 · ELO hanya dari PvP' });
  return { embeds: [embed] };
}

function activeGameOrNull(userId) {
  return manager.activeGame(userId) || null;
}

async function replyBoard(message, game, note, send) {
  const payload = interactions.gamePayload(game, { note });
  const sent = await send(payload);
  if (sent?.id) {
    database.updateGame(game.game_id, { message_id: sent.id, channel_id: sent.channelId || message.channelId });
  }
  return sent;
}

async function fetchBoardMessage(message, game) {
  const channelId = game.channel_id || message.channelId;
  const client = message.client;
  if (!client?.channels) return null;
  const channel = client.channels.cache?.get?.(channelId)
    || await client.channels.fetch?.(channelId)?.catch(() => null);
  if (!channel?.messages?.fetch || !game.message_id) return null;
  return channel.messages.fetch(game.message_id).catch(() => null);
}

async function refreshBoard(message, game, note, send) {
  const payload = interactions.gamePayload(game, { note });
  const target = await fetchBoardMessage(message, game);
  if (target?.edit) {
    await target.edit(payload);
    return target;
  }
  return replyBoard(message, game, note, send);
}

async function playAction(message, rest, prefix, send) {
  const opponent = mentionedUser(message);
  if (!opponent) {
    return send({ content: NO + ' Sebut lawannya: `' + prefix + ' chess play @lawan [putih|hitam|acak]`' });
  }
  if (opponent.bot) {
    return send({ content: NO + ' Kamu tidak bisa menantang bot. Untuk melawan Stockfish pakai `' + prefix + ' chess ai`.', allowedMentions: { parse: [] } });
  }
  if (opponent.id === message.author.id) {
    return send({ content: NO + ' Kamu tidak bisa menantang dirimu sendiri.' });
  }
  const color = parseColor(rest.find(arg => !isMentionToken(arg) && !resolveTimeMode(arg))) || 'random';
  const timeMode = parseTimeMode(rest) || DEFAULT_TIME_MODE;

  let challenge;
  try {
    challenge = manager.createChallenge({
      challengerId: message.author.id,
      opponentId: opponent.id,
      color,
      timeMode,
      guildId: message.guildId,
      channelId: message.channelId,
    });
  } catch (error) {
    return send({ content: NO + ' ' + error.message });
  }

  const sent = await send({
    content: utils.mention(opponent.id),
    embeds: [components.challengeEmbed(challenge)],
    components: components.challengeRows(challenge),
    allowedMentions: { users: [opponent.id] },
  });
  challenge.messageId = sent?.id || null;
  challenge.channelId = message.channelId;
  return sent;
}

async function pveAction(message, rest, prefix, send) {
  const difficulty = parseDifficulty(rest[0]);
  if (!difficulty) {
    return send({ content: NO + ' Pilih kesulitan: `' + prefix + ' chess ai mudah|sedang|sulit [putih|hitam]`' });
  }
  if (!ai.isAvailable()) {
    return send({
      content: [
        NO + ' Stockfish belum terpasang di server ini, jadi mode PvE belum bisa dipakai.',
        'Set environment variable `STOCKFISH_PATH` ke executable Stockfish (contoh `/usr/games/stockfish`).',
        'Mode PvP tetap bisa dimainkan dengan `' + prefix + ' chess play @lawan`.',
      ].join('\n'),
    });
  }
  const color = parseColor(rest[1]) === 'random' ? 'white' : (parseColor(rest[1]) || 'white');
  const timeMode = parseTimeMode(rest) || DEFAULT_TIME_MODE;

  let game;
  try {
    game = manager.createPve({ userId: message.author.id, difficulty, color, timeMode, channelId: message.channelId });
  } catch (error) {
    return send({ content: NO + ' ' + error.message });
  }

  const sent = await replyBoard(message, game, null, send);
  if (manager.aiSide(game) === 'white') {
    const turn = await manager.playAiTurn(game.game_id);
    if (turn?.game) await refreshBoard(message, turn.game, turn.move ? BOT + ' Stockfish: ' + turn.move.san : null, send);
  }
  return sent;
}

async function moveAction(message, rest, prefix, send) {
  const input = rest[0];
  if (!input) {
    return send({ content: NO + ' Format: `' + prefix + ' chess move e2e4` atau `' + prefix + ' chess move Qf5` (promosi: `e7e8q`)' });
  }
  const game = activeGameOrNull(message.author.id);
  if (!game) {
    return send({ content: NO + ' Kamu tidak punya pertandingan aktif. Mulai dengan `' + prefix + ' chess play @lawan` atau `' + prefix + ' chess ai mudah`.' });
  }

  let result;
  try {
    result = await manager.makeMove(game.game_id, message.author.id, input);
  } catch (error) {
    return send({ content: NO + ' ' + error.message });
  }

  await refreshBoard(message, result.game, PAWN + ' ' + result.move.san, send);
  if (result.game.mode === 'pve' && result.game.status === 'active') {
    const turn = await manager.playAiTurn(result.game.game_id);
    if (turn?.game) await refreshBoard(message, turn.game, turn.move ? BOT + ' Stockfish: ' + turn.move.san : null, send);
  }
  return true;
}

async function boardAction(message, prefix, send) {
  const game = activeGameOrNull(message.author.id);
  if (!game) {
    return send({ content: NO + ' Kamu tidak punya pertandingan aktif. Mulai dengan `' + prefix + ' chess play @lawan`.' });
  }
  return replyBoard(message, game, null, send);
}

async function fenAction(message, prefix, send) {
  const game = activeGameOrNull(message.author.id);
  if (!game) {
    return send({ content: NO + ' Kamu tidak punya pertandingan aktif. Mulai dengan `' + prefix + ' chess play @lawan`.' });
  }
  return send({ content: components.fenText(game) });
}

async function drawAction(message, rest, prefix, send) {
  const game = activeGameOrNull(message.author.id);
  if (!game) {
    return send({ content: NO + ' Kamu tidak punya pertandingan aktif. Mulai dengan `' + prefix + ' chess play @lawan`.' });
  }
  const verb = String(rest[0] || '').toLowerCase();
  const acceptWords = ['accept', 'terima', 'ya', 'setuju'];
  const declineWords = ['decline', 'tolak', 'tidak', 'no'];

  try {
    if (acceptWords.includes(verb)) {
      const done = await manager.acceptDraw(game.game_id, message.author.id);
      return refreshBoard(message, done.game, DRAW + ' Draw disepakati.', send);
    }
    if (declineWords.includes(verb)) {
      const updated = await manager.declineDraw(game.game_id, message.author.id);
      return refreshBoard(message, updated, 'Tawaran draw ditolak.', send);
    }
    const offered = await manager.offerDraw(game.game_id, message.author.id);
    return refreshBoard(message, offered, DRAW + ' ' + message.author.username + ' menawarkan draw.', send);
  } catch (error) {
    return send({ content: NO + ' ' + error.message });
  }
}

async function resignAction(message, prefix, send) {
  const game = activeGameOrNull(message.author.id);
  if (!game) {
    return send({ content: NO + ' Kamu tidak punya pertandingan aktif. Mulai dengan `' + prefix + ' chess play @lawan`.' });
  }
  let done;
  try {
    done = await manager.resign(game.game_id, message.author.id);
  } catch (error) {
    return send({ content: NO + ' ' + error.message });
  }
  if (!done.applied) return send({ content: 'Pertandingan ini sudah selesai.' });
  return refreshBoard(message, done.game, FLAG + ' ' + message.author.username + ' menyerah.', send);
}

function pendingChallengeFor(userId) {
  return manager.listChallenges().find(challenge => challenge.opponentId === userId) || null;
}

async function acceptAction(message, prefix, send) {
  const challenge = pendingChallengeFor(message.author.id);
  if (!challenge) {
    return send({ content: NO + ' Tidak ada tantangan masuk untukmu. Minta lawan mengirim `' + prefix + ' chess play @kamu`.' });
  }
  let result;
  try {
    result = await manager.acceptChallenge(challenge.id, message.author.id, { channelId: message.channelId });
  } catch (error) {
    return send({ content: NO + ' ' + error.message });
  }
  const sent = await replyBoard(message, result.game, SWORDS + ' Pertandingan dimulai. Putih jalan lebih dulu.', send);
  await closeChallengeMessage(message, challenge, OK + ' Tantangan diterima.').catch(() => {});
  return sent;
}

async function declineAction(message, prefix, send) {
  const challenge = pendingChallengeFor(message.author.id);
  if (!challenge) {
    return send({ content: NO + ' Tidak ada tantangan masuk untukmu.' });
  }
  try {
    manager.declineChallenge(challenge.id, message.author.id);
  } catch (error) {
    return send({ content: NO + ' ' + error.message });
  }
  await closeChallengeMessage(message, challenge, NO + ' Tantangan ditolak.').catch(() => {});
  return send({ content: NO + ' Tantangan dari <@' + challenge.challengerId + '> ditolak.', allowedMentions: { parse: [] } });
}

async function closeChallengeMessage(message, challenge, note) {
  const client = message.client;
  if (!client?.channels || !challenge.messageId) return;
  const channel = client.channels.cache?.get?.(challenge.channelId)
    || await client.channels.fetch?.(challenge.channelId)?.catch(() => null);
  const target = channel?.messages?.fetch ? await channel.messages.fetch(challenge.messageId).catch(() => null) : null;
  if (!target?.edit) return;
  await target.edit({
    embeds: [components.challengeEmbed(challenge).setDescription(note)],
    components: [],
  });
}

function targetUser(message, rest) {
  const mentioned = mentionedUser(message);
  if (mentioned) return mentioned;
  const id = rest.find(arg => /^\d{17,20}$/.test(arg));
  return id ? { id } : message.author;
}

// Kartu profil memakai identitas server (nickname + avatar server). Member hanya
// ada di guild, jadi di DM atau saat fetch gagal dipakai user global.
async function memberFor(message, user) {
  const guild = message.guild;
  if (!guild?.members) return null;
  if (message.member && String(message.author?.id) === String(user.id)) return message.member;
  const cached = guild.members.cache?.get?.(String(user.id));
  if (cached) return cached;
  if (typeof guild.members.fetch !== 'function') return null;
  return guild.members.fetch(String(user.id)).catch(() => null);
}

async function profileAction(message, rest, send) {
  const user = targetUser(message, rest);
  const member = await memberFor(message, user);
  const profile = ranking.profile(user.id);
  return send(await profileCard.profileMessage(user, profile, ranking.recentResults(user.id), { member }));
}

async function leaderboardAction(send) {
  return send({ embeds: [components.leaderboardEmbed(ranking.leaderboard(LEADERBOARD_SIZE))] });
}

async function historyAction(message, rest, send) {
  const user = targetUser(message, rest);
  const total = database.countGamesForUser(user.id);
  const games = database.listGamesForUser(user.id, 10, 0);
  return send({
    embeds: [components.matchHistoryEmbed(games, { user, page: 0, totalPages: Math.max(1, Math.ceil(total / 10)), total })],
  });
}

async function handleChessCommand(message, args = [], prefix = 'd', deps = {}) {
  const send = payload => (deps.send ? deps.send(message, payload) : message.reply(payload));
  const action = String(args[0] || 'help').toLowerCase();
  const rest = args.slice(1);

  try {
    if (['help', 'bantuan', '?', ''].includes(action)) return send(usagePayload(prefix));
    if (['play', 'tantang', 'pvp'].includes(action)) return playAction(message, rest, prefix, send);
    if (['ai', 'pve', 'bot'].includes(action)) return pveAction(message, rest, prefix, send);
    if (['move', 'mv', 'jalan', 'langkah'].includes(action)) return moveAction(message, rest, prefix, send);
    if (['board', 'papan'].includes(action)) return boardAction(message, prefix, send);
    if (['fen', 'copyfen'].includes(action)) return fenAction(message, prefix, send);
    if (['draw', 'seri'].includes(action)) return drawAction(message, rest, prefix, send);
    if (['resign', 'nyerah', 'menyerah'].includes(action)) return resignAction(message, prefix, send);
    if (['accept', 'terima'].includes(action)) return acceptAction(message, prefix, send);
    if (['decline', 'tolak'].includes(action)) return declineAction(message, prefix, send);
    if (['profile', 'profil', 'me', 'stat'].includes(action)) return profileAction(message, rest, send);
    if (['lb', 'leaderboard', 'top', 'rank'].includes(action)) return leaderboardAction(send);
    if (['history', 'riwayat', 'hist'].includes(action)) return historyAction(message, rest, send);
    return send(usagePayload(prefix));
  } catch (error) {
    return send({ content: NO + ' ' + (error.message || 'Terjadi kesalahan pada pertandingan.') });
  }
}

module.exports = {
  handleChessCommand,
  parseColor,
  parseDifficulty,
  usagePayload,
  parseTimeMode,
};
