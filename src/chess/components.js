// Komponen Discord untuk Dragneel Chess: embed, tombol, select menu, dan modal.
//
// customId selalu berbentuk `chess:<aksi>:<argumen>` dan jauh di bawah batas 100
// karakter Discord. Tidak ada state di dalam customId selain id game/user, jadi
// tombol lama tidak bisa mengubah pertandingan lain.

const {
  ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder,
  ModalBuilder, StringSelectMenuBuilder, StringSelectMenuOptionBuilder, TextInputBuilder, TextInputStyle,
} = require('discord.js');
const { DIFFICULTIES, LEADERBOARD_SIZE } = require('./config');
const { appEmoji } = require('../services/appEmoji');
// Ikon memakai emoji aplikasi bot; argumen kedua adalah fallback unicode.
const PAWN = appEmoji.emoji('chess_pawn', '♟️');
const WHITE = appEmoji.emoji('chess_white', '⚪');
const BLACK = appEmoji.emoji('chess_black', '⚫');
const WARN = appEmoji.emoji('ui_warn', '⚠️');
const DRAW = appEmoji.emoji('chess_draw', '🤝');
const SWORDS = appEmoji.emoji('chess_swords', '⚔️');
const OK = appEmoji.emoji('ui_ok', '✅');
const NO = appEmoji.emoji('ui_no', '✖️');
const CHART = appEmoji.emoji('ui_chart', '📊');
const TROPHY = appEmoji.emoji('ui_trophy', '🏆');
const SCROLL = appEmoji.emoji('chess_scroll', '📜');
const FLAG = appEmoji.emoji('chess_flag', '🏳️');
const CLIPBOARD = appEmoji.emoji('ui_clipboard', '📋');
const database = require('./database');
const engine = require('./engine');
const timer = require('./timer');
const utils = require('./utils');

const PREFIX = 'chess:';

const ACTIONS = {
  CHALLENGE_ACCEPT: 'ca',
  CHALLENGE_DECLINE: 'cd',
  MOVE: 'mv',
  DRAW: 'dr',
  DRAW_ACCEPT: 'da',
  DRAW_DECLINE: 'dd',
  RESIGN: 'rs',
  HISTORY: 'hi',
  HISTORY_PAGE: 'hp',
  FEN: 'fn',
  LEGAL: 'lg',
};

const COLOR = {
  active: 0x7cc7ff,
  win: 0xa6f36b,
  draw: 0xffcf6b,
  danger: 0xff7777,
};

const PIECE_NAME = {
  p: 'Pion', n: 'Kuda', b: 'Uskup', r: 'Benteng', q: 'Ratu', k: 'Raja',
};

function customId(action, ...args) {
  return PREFIX + action + ':' + args.filter(value => value !== undefined && value !== null).join(':');
}

function isChessId(id) {
  return typeof id === 'string' && id.startsWith(PREFIX);
}

function parseCustomId(id) {
  if (!isChessId(id)) return null;
  const parts = id.slice(PREFIX.length).split(':');
  return { action: parts[0], args: parts.slice(1) };
}

function modeLabel(game) {
  if (game.mode === 'pve') {
    const difficulty = DIFFICULTIES[game.difficulty] || DIFFICULTIES.medium;
    return 'PvE · ' + difficulty.label;
  }
  return 'PvP';
}

function playerLine(game, side) {
  const id = utils.userIdOf(game, side);
  if (id === 'ai') {
    const difficulty = DIFFICULTIES[game.difficulty] || DIFFICULTIES.medium;
    return '**Stockfish** (' + difficulty.label + ')';
  }
  const player = database.getPlayer(id);
  return utils.mention(id) + (player ? ' · ' + player.elo + ' Elo' : ' · 1200 Elo');
}

function moveListText(game, maxPlies = 8) {
  const moves = require('./manager').parseMoves(game.moves);
  if (!moves.length) return 'Belum ada langkah.';
  const shown = moves.slice(-maxPlies);
  const startNumber = Math.floor((moves.length - shown.length) / 2) + 1;
  const parts = [];
  for (let i = 0; i < shown.length; i += 2) {
    const white = shown[i]?.san || '';
    const black = shown[i + 1]?.san || '';
    parts.push((startNumber + Math.floor(i / 2)) + '. ' + white + (black ? ' ' + black : ''));
  }
  return utils.truncate(parts.join(' '), 300);
}

function gameEmbed(game, { note } = {}) {
  const chess = engine.create(game.fen);
  const clocks = timer.clocks(game);
  const turn = clocks.turn;
  const finished = game.status !== 'active';
  const inCheck = !finished && engine.inCheck(chess);

  const lines = [];
  if (finished) {
    lines.push('**Hasil:** ' + utils.resultText(game));
  } else {
    lines.push('Giliran **' + (turn === 'white' ? 'Putih' : 'Hitam') + '** · ' + utils.mention(utils.userIdOf(game, turn) === 'ai' ? null : utils.userIdOf(game, turn)));
    if (inCheck) lines.push(WARN + ' **Skak!**');
  }
  if (game.draw_offer_by) lines.push(DRAW + ' Tawaran draw dari ' + utils.mention(game.draw_offer_by) + ' — menunggu jawaban lawan.');
  if (note) lines.push(note);
  lines.push('Langkah: ' + moveListText(game));

  const embed = new EmbedBuilder()
    .setColor(finished ? (game.result === 'draw' ? COLOR.draw : COLOR.win) : COLOR.active)
    .setTitle(PAWN + ' Dragneel Chess · ' + modeLabel(game))
    .setDescription(lines.join('\n'))
    .addFields(
      { name: WHITE + ' Putih · ' + utils.clockText(clocks.white), value: playerLine(game, 'white'), inline: true },
      { name: BLACK + ' Hitam · ' + utils.clockText(clocks.black), value: playerLine(game, 'black'), inline: true },
    )
    .setFooter({ text: utils.timeModeLabel(game) + ' · ID ' + game.game_id })
    .setImage('attachment://board.png');

  return embed;
}

function gameAttachment(buffer) {
  return new AttachmentBuilder(buffer, { name: 'board.png' });
}

function gameRows(game, { page = 0 } = {}) {
  const rows = [];
  const finished = game.status !== 'active';
  const id = game.game_id;

  const controls = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(customId(ACTIONS.MOVE, id)).setLabel('Move').setEmoji(PAWN).setStyle(ButtonStyle.Primary).setDisabled(finished),
    new ButtonBuilder().setCustomId(customId(ACTIONS.DRAW, id)).setLabel('Offer Draw').setEmoji(DRAW).setStyle(ButtonStyle.Secondary).setDisabled(finished || Boolean(game.draw_offer_by) || game.mode === 'pve'),
    new ButtonBuilder().setCustomId(customId(ACTIONS.RESIGN, id)).setLabel('Resign').setEmoji(FLAG).setStyle(ButtonStyle.Danger).setDisabled(finished),
    new ButtonBuilder().setCustomId(customId(ACTIONS.HISTORY, id, page)).setLabel('Move History').setEmoji(SCROLL).setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(customId(ACTIONS.FEN, id)).setLabel('Copy FEN').setEmoji(CLIPBOARD).setStyle(ButtonStyle.Secondary),
  );
  rows.push(controls);

  if (game.draw_offer_by) {
    rows.push(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(customId(ACTIONS.DRAW_ACCEPT, id)).setLabel('Accept Draw').setStyle(ButtonStyle.Success).setDisabled(finished),
      new ButtonBuilder().setCustomId(customId(ACTIONS.DRAW_DECLINE, id)).setLabel('Decline Draw').setStyle(ButtonStyle.Secondary).setDisabled(finished),
    ));
  }

  const chess = engine.create(game.fen);
  if (!finished) {
    const options = [];
    for (const row of chess.board()) {
      for (const cell of row) {
        if (!cell) continue;
        const side = cell.color === 'w' ? 'white' : 'black';
        if (side !== engine.turnSide(chess)) continue;
        options.push(new StringSelectMenuOptionBuilder()
          .setLabel(cell.square + ' — ' + PIECE_NAME[cell.type])
          .setValue(cell.square));
      }
    }
    if (options.length) {
      rows.push(new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(customId(ACTIONS.LEGAL, game.game_id))
          .setPlaceholder('Lihat langkah legal sebuah bidak')
          .addOptions(options.slice(0, 25)),
      ));
    }
  }
  return rows;
}

function gameMessage(game, { board, note, page = 0 } = {}) {
  const payload = { embeds: [gameEmbed(game, { note })], components: gameRows(game, { page }) };
  if (board) payload.files = [gameAttachment(board)];
  return payload;
}

// Discord tidak punya komponen clipboard, jadi FEN dikirim sebagai inline code:
// sekali ketuk untuk menyalin, tanpa memakan satu blok pesan.
function fenText(game) {
  const turn = game.fen.split(' ')[1] === 'b' ? 'Hitam' : 'Putih';
  const status = game.status === 'active' ? 'giliran ' + turn : 'pertandingan selesai';
  return CLIPBOARD + ' **FEN** · ' + status + '\n`' + game.fen + '`';
}

function challengeEmbed(challenge) {
  const color = challenge.color === 'random' ? 'acak' : (challenge.color === 'white' ? 'Putih' : 'Hitam');
  return new EmbedBuilder()
    .setColor(COLOR.active)
    .setTitle(SWORDS + ' Tantangan Catur')
    .setDescription([
      utils.mention(challenge.challengerId) + ' menantang ' + utils.mention(challenge.opponentId),
      'Warna: **' + color + '** · ' + utils.timeModeLabel({ time_mode: challenge.timeMode }),
      'Tantangan kedaluwarsa <t:' + Math.floor(challenge.expiresAt / 1000) + ':R>.',
    ].join('\n'))
    .setFooter({ text: 'Hanya pemain yang ditantang yang bisa menerima' });
}

function challengeRows(challenge) {
  return [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(customId(ACTIONS.CHALLENGE_ACCEPT, challenge.id)).setLabel('Accept').setEmoji(OK).setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(customId(ACTIONS.CHALLENGE_DECLINE, challenge.id)).setLabel('Decline').setEmoji(NO).setStyle(ButtonStyle.Secondary),
  )];
}

function moveModal(game) {
  return new ModalBuilder()
    .setCustomId(customId(ACTIONS.MOVE, game.game_id))
    .setTitle('Langkah · ' + (engine.turnSide(engine.create(game.fen)) === 'white' ? 'Putih' : 'Hitam'))
    .addComponents(new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId('move')
        .setLabel('Langkah (e2e4 atau Qf5)')
        .setStyle(TextInputStyle.Short)
        .setMinLength(2)
        .setMaxLength(6)
        .setRequired(true)
        .setPlaceholder('e2e4 · Qf5 · promosi: e7e8q'),
    ));
}

// Dipakai sebagai cadangan kalau kartu gambar gagal dibuat, jadi semua nilai
// diberi default: Discord menolak field dengan nilai undefined.
function profileEmbed(user, profile) {
  const name = (user && (user.globalName || user.username)) || profile.user_id;
  const rank = profile.rank ? '#' + profile.rank : 'belum berperingkat';
  const num = value => String(Number(value) || 0);
  return new EmbedBuilder()
    .setColor(COLOR.active)
    .setTitle(CHART + ' Profil Catur · ' + name)
    .addFields(
      { name: 'Elo', value: num(profile.elo), inline: true },
      { name: 'Peringkat', value: rank, inline: true },
      { name: 'Win rate', value: profile.winRate || '0.0%', inline: true },
      { name: 'Menang', value: num(profile.wins), inline: true },
      { name: 'Kalah', value: num(profile.losses), inline: true },
      { name: 'Draw', value: num(profile.draws), inline: true },
      { name: 'Total PvP', value: num(profile.games), inline: true },
      { name: 'Total PvE', value: num(profile.pveGames), inline: true },
    )
    .setFooter({ text: 'Hanya pertandingan PvP yang memengaruhi Elo' });
}

function leaderboardEmbed(rows) {
  const embed = new EmbedBuilder()
    .setColor(COLOR.draw)
    .setTitle(TROPHY + ' Leaderboard Catur Global')
    .setFooter({ text: 'Urutan: Elo, lalu jumlah kemenangan, lalu total pertandingan' });
  if (!rows.length) {
    embed.setDescription('Belum ada pertandingan PvP yang selesai.');
    return embed;
  }
  embed.setDescription(rows.slice(0, LEADERBOARD_SIZE).map(row => {
    const rank = appEmoji.medal(row.rank) || '**#' + row.rank + '**';
    return rank + ' ' + utils.mention(row.user_id) + ' · **' + row.elo + '** Elo · '
      + row.wins + 'W/' + row.losses + 'L/' + row.draws + 'D · ' + row.winRate;
  }).join('\n'));
  return embed;
}

function matchHistoryEmbed(games, { user, page, totalPages, total }) {
  const embed = new EmbedBuilder()
    .setColor(COLOR.active)
    .setTitle(SCROLL + ' Riwayat Catur · ' + (user ? (user.globalName || user.username) : 'pemain'))
    .setFooter({ text: 'Halaman ' + (page + 1) + '/' + Math.max(1, totalPages) + ' · ' + total + ' pertandingan' });
  if (!games.length) {
    embed.setDescription('Belum ada pertandingan.');
    return embed;
  }
  embed.setDescription(games.map(game => {
    const side = utils.sideOf(game, user?.id || '') || (game.white_id === 'ai' ? 'white' : 'black');
    const opponent = utils.userIdOf(game, utils.opposite(side));
    const opponentText = opponent === 'ai' ? 'Stockfish' : utils.mention(opponent);
    const result = game.status !== 'active' ? utils.resultText(game) : '⏳ masih berjalan';
    const when = '<t:' + Math.floor((game.finished_at || game.created_at) / 1000) + ':R>';
    return '• ' + when + ' · ' + (side === 'white' ? WHITE : BLACK) + ' vs ' + opponentText + ' · ' + result;
  }).join('\n'));
  return embed;
}

const MOVES_PER_PAGE = 12;

// Riwayat langkah untuk satu pertandingan; ditampilkan ephemeral supaya papan
// utama tidak tertimpa.
function moveHistoryEmbed(game, page = 0) {
  const moves = require('./manager').parseMoves(game.moves);
  const totalPages = Math.max(1, Math.ceil(moves.length / MOVES_PER_PAGE));
  const current = Math.min(Math.max(0, page), totalPages - 1);
  const start = current * MOVES_PER_PAGE;
  const slice = moves.slice(start, start + MOVES_PER_PAGE);
  const lines = [];
  for (let i = 0; i < slice.length; i += 2) {
    const number = Math.floor((start + i) / 2) + 1;
    const white = slice[i]?.san || '';
    const black = slice[i + 1]?.san || '';
    lines.push('`' + number + '.` ' + white + (black ? ' ' + black : ''));
  }
  return new EmbedBuilder()
    .setColor(COLOR.active)
    .setTitle(SCROLL + ' Riwayat Langkah')
    .setDescription(lines.length ? lines.join('\n') : 'Belum ada langkah.')
    .setFooter({ text: 'Halaman ' + (current + 1) + '/' + totalPages + ' · ' + moves.length + ' langkah' });
}

function moveHistoryPages(game) {
  const moves = require('./manager').parseMoves(game.moves);
  return Math.max(1, Math.ceil(moves.length / MOVES_PER_PAGE));
}

function moveHistoryRows(gameId, page, totalPages) {
  return [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(customId(ACTIONS.HISTORY_PAGE, gameId, Math.max(0, page - 1))).setLabel('Sebelumnya').setStyle(ButtonStyle.Secondary).setDisabled(page <= 0),
    new ButtonBuilder().setCustomId(customId(ACTIONS.HISTORY_PAGE, gameId, Math.min(totalPages - 1, page + 1))).setLabel('Berikutnya').setStyle(ButtonStyle.Secondary).setDisabled(page >= totalPages - 1),
  )];
}

module.exports = {
  PREFIX,
  ACTIONS,
  COLOR,
  customId,
  isChessId,
  parseCustomId,
  modeLabel,
  moveListText,
  gameEmbed,
  gameRows,
  gameMessage,
  gameAttachment,
  challengeEmbed,
  challengeRows,
  moveModal,
  fenText,
  profileEmbed,
  leaderboardEmbed,
  matchHistoryEmbed,
  moveHistoryEmbed,
  moveHistoryPages,
  moveHistoryRows,
};
