// Routing interaksi Dragneel Chess (tombol, select menu, modal).
//
// Setiap handler memvalidasi: game ada, masih aktif, dan user yang menekan
// memang pemain di game itu. Pesan error dikirim ephemeral supaya papan utama
// tidak berubah saat langkah ilegal.

const { MessageFlags } = require('discord.js');
const { appEmoji } = require('../services/appEmoji');
const NO = appEmoji.emoji('ui_no', '❌');
const SWORDS = appEmoji.emoji('chess_swords', '⚔️');
const PAWN = appEmoji.emoji('chess_pawn', '♟️');
const BOT = appEmoji.emoji('chess_bot', '🤖');
const FLAG = appEmoji.emoji('chess_flag', '🏳️');
const DRAW = appEmoji.emoji('chess_draw', '🤝');
const components = require('./components');
const manager = require('./manager');
const renderer = require('./renderer');
const engine = require('./engine');
const database = require('./database');

const EPHEMERAL = MessageFlags.Ephemeral;

function boardFor(game) {
  const chess = engine.create(game.fen);
  const turn = engine.turnSide(chess);
  const occupied = [];
  for (const row of chess.board()) {
    for (const cell of row) if (cell) occupied.push(cell.square);
  }
  return renderer.renderBoard({
    fen: game.fen,
    orientation: turn,
    lastMove: manager.lastMove(game),
    checkSquare: engine.inCheck(chess) ? engine.kingSquare(chess, turn) : null,
    occupied,
  });
}

function gamePayload(game, extra = {}) {
  return components.gameMessage(game, { board: boardFor(game), ...extra });
}

function rememberMessage(game, interaction) {
  const messageId = interaction.message?.id;
  const channelId = interaction.channelId;
  const fields = {};
  if (messageId) fields.message_id = messageId;
  if (channelId) fields.channel_id = channelId;
  if (!Object.keys(fields).length) return game;
  return database.updateGame(game.game_id, fields);
}

async function replyError(interaction, message) {
  const payload = { content: NO + ' ' + message, flags: EPHEMERAL };
  if (interaction.replied || interaction.deferred) await interaction.followUp(payload);
  else await interaction.reply(payload);
}

function requireGame(gameId) {
  const game = database.getGame(gameId);
  if (!game) throw new manager.ChessError('Pertandingan tidak ditemukan.');
  return game;
}

async function onChallengeAccept(interaction, challengeId) {
  const challenge = manager.getChallenge(challengeId);
  if (!challenge) {
    await interaction.reply({ content: '⌛ Tantangan ini sudah kedaluwarsa. Buat tantangan baru dengan `/chess play`.', flags: EPHEMERAL });
    return true;
  }
  if (interaction.user.id !== challenge.opponentId) {
    await interaction.reply({ content: NO + ' Hanya pemain yang ditantang yang bisa menerima tantangan ini.', flags: EPHEMERAL });
    return true;
  }
  let result;
  try {
    result = manager.acceptChallenge(challengeId, interaction.user.id, { channelId: interaction.channelId });
  } catch (error) {
    await interaction.reply({ content: NO + ' ' + error.message, flags: EPHEMERAL });
    return true;
  }
  const game = rememberMessage(result.game, interaction);
  await interaction.update(gamePayload(game, { note: SWORDS + ' Pertandingan dimulai. Putih jalan lebih dulu.' }));
  return true;
}

async function onChallengeDecline(interaction, challengeId) {
  const challenge = manager.getChallenge(challengeId);
  if (!challenge) {
    await interaction.reply({ content: '⌛ Tantangan ini sudah kedaluwarsa.', flags: EPHEMERAL });
    return true;
  }
  if (interaction.user.id !== challenge.opponentId) {
    await interaction.reply({ content: NO + ' Hanya pemain yang ditantang yang bisa menolak tantangan ini.', flags: EPHEMERAL });
    return true;
  }
  manager.declineChallenge(challengeId, interaction.user.id);
  await interaction.update({
    embeds: [components.challengeEmbed(challenge).setDescription(NO + ' Tantangan ditolak oleh ' + interaction.user.toString() + '.')],
    components: [],
  });
  return true;
}

async function onMoveButton(interaction, gameId) {
  const game = requireGame(gameId);
  if (game.status !== 'active') throw new manager.ChessError('Pertandingan ini sudah selesai.');
  const side = game.white_id === interaction.user.id ? 'white' : game.black_id === interaction.user.id ? 'black' : null;
  if (!side) {
    await interaction.reply({ content: NO + ' Kamu bukan pemain di pertandingan ini.', flags: EPHEMERAL });
    return true;
  }
  const chess = engine.create(game.fen);
  if (engine.turnSide(chess) !== side) {
    await interaction.reply({ content: '⏳ Belum giliranmu.', flags: EPHEMERAL });
    return true;
  }
  await interaction.showModal(components.moveModal(game));
  return true;
}

async function onMoveSubmit(interaction, gameId) {
  const raw = interaction.fields.getTextInputValue('move');
  await interaction.deferUpdate();
  let result;
  try {
    result = await manager.makeMove(gameId, interaction.user.id, raw);
  } catch (error) {
    await interaction.followUp({ content: NO + ' ' + error.message, flags: EPHEMERAL });
    return true;
  }
  rememberMessage(result.game, interaction);
  await interaction.editReply(gamePayload(result.game, { note: PAWN + ' ' + result.move.san }));

  if (result.game.mode === 'pve' && result.game.status === 'active') {
    const aiTurn = await manager.playAiTurn(result.game.game_id);
    if (aiTurn?.game) {
      await interaction.editReply(gamePayload(aiTurn.game, {
        note: aiTurn.move ? BOT + ' Stockfish: ' + aiTurn.move.san : undefined,
      }));
    }
  }
  return true;
}

async function onResign(interaction, gameId) {
  let done;
  try {
    done = await manager.resign(gameId, interaction.user.id);
  } catch (error) {
    await replyError(interaction, error.message);
    return true;
  }
  if (!done.applied) {
    await replyError(interaction, 'Pertandingan ini sudah selesai.');
    return true;
  }
  rememberMessage(done.game, interaction);
  await interaction.update(gamePayload(done.game, { note: FLAG + ' ' + interaction.user.username + ' menyerah.' }));
  return true;
}

async function onDrawOffer(interaction, gameId) {
  let game;
  try {
    game = await manager.offerDraw(gameId, interaction.user.id);
  } catch (error) {
    await replyError(interaction, error.message);
    return true;
  }
  rememberMessage(game, interaction);
  await interaction.update(gamePayload(game, { note: DRAW + ' ' + interaction.user.username + ' menawarkan draw.' }));
  return true;
}

async function onDrawAccept(interaction, gameId) {
  let done;
  try {
    done = await manager.acceptDraw(gameId, interaction.user.id);
  } catch (error) {
    await replyError(interaction, error.message);
    return true;
  }
  if (!done.applied) {
    await replyError(interaction, 'Pertandingan ini sudah selesai.');
    return true;
  }
  rememberMessage(done.game, interaction);
  await interaction.update(gamePayload(done.game, { note: DRAW + ' Draw disepakati.' }));
  return true;
}

async function onDrawDecline(interaction, gameId) {
  let game;
  try {
    game = await manager.declineDraw(gameId, interaction.user.id);
  } catch (error) {
    await replyError(interaction, error.message);
    return true;
  }
  rememberMessage(game, interaction);
  await interaction.update(gamePayload(game, { note: 'Tawaran draw ditolak.' }));
  return true;
}

async function onCopyFen(interaction, gameId) {
  const game = requireGame(gameId);
  await interaction.reply({ content: components.fenText(game), flags: EPHEMERAL });
  return true;
}

async function onMoveHistory(interaction, gameId, page = 0) {
  const game = requireGame(gameId);
  const totalPages = components.moveHistoryPages(game);
  await interaction.reply({
    embeds: [components.moveHistoryEmbed(game, page)],
    components: components.moveHistoryRows(gameId, page, totalPages),
    flags: EPHEMERAL,
  });
  return true;
}

async function onMoveHistoryPage(interaction, gameId, page) {
  const game = requireGame(gameId);
  const totalPages = components.moveHistoryPages(game);
  await interaction.update({
    embeds: [components.moveHistoryEmbed(game, page)],
    components: components.moveHistoryRows(gameId, page, totalPages),
  });
  return true;
}

// Select menu "lihat langkah legal": hasilnya ephemeral, jadi papan utama tidak
// berubah dan pemain lain tidak melihat highlight milik lawan.
async function onLegalSelect(interaction, gameId) {
  const game = requireGame(gameId);
  if (game.status !== 'active') {
    await interaction.reply({ content: 'Pertandingan ini sudah selesai.', flags: EPHEMERAL });
    return true;
  }
  const side = game.white_id === interaction.user.id ? 'white' : game.black_id === interaction.user.id ? 'black' : null;
  if (!side) {
    await interaction.reply({ content: NO + ' Kamu bukan pemain di pertandingan ini.', flags: EPHEMERAL });
    return true;
  }
  const chess = engine.create(game.fen);
  const square = interaction.values?.[0];
  const targets = engine.legalTargets(chess, square);
  const occupied = [];
  for (const row of chess.board()) {
    for (const cell of row) if (cell) occupied.push(cell.square);
  }
  const buffer = renderer.renderBoard({
    fen: game.fen,
    orientation: engine.turnSide(chess),
    lastMove: manager.lastMove(game),
    checkSquare: engine.inCheck(chess) ? engine.kingSquare(chess, engine.turnSide(chess)) : null,
    legal: targets,
    occupied,
  });
  await interaction.reply({
    content: targets.length
      ? 'Langkah legal dari **' + square + '**: `' + targets.join('`, `') + '`'
      : 'Tidak ada langkah legal dari **' + square + '**.',
    files: [components.gameAttachment(buffer)],
    flags: EPHEMERAL,
  });
  return true;
}

const BUTTON_HANDLERS = {
  [components.ACTIONS.CHALLENGE_ACCEPT]: (interaction, args) => onChallengeAccept(interaction, args[0]),
  [components.ACTIONS.CHALLENGE_DECLINE]: (interaction, args) => onChallengeDecline(interaction, args[0]),
  [components.ACTIONS.MOVE]: (interaction, args) => onMoveButton(interaction, args[0]),
  [components.ACTIONS.DRAW]: (interaction, args) => onDrawOffer(interaction, args[0]),
  [components.ACTIONS.DRAW_ACCEPT]: (interaction, args) => onDrawAccept(interaction, args[0]),
  [components.ACTIONS.DRAW_DECLINE]: (interaction, args) => onDrawDecline(interaction, args[0]),
  [components.ACTIONS.RESIGN]: (interaction, args) => onResign(interaction, args[0]),
  [components.ACTIONS.HISTORY]: (interaction, args) => onMoveHistory(interaction, args[0], Number(args[1] || 0)),
  [components.ACTIONS.HISTORY_PAGE]: (interaction, args) => onMoveHistoryPage(interaction, args[0], Number(args[1] || 0)),
  [components.ACTIONS.FEN]: (interaction, args) => onCopyFen(interaction, args[0]),
};

function isChessButton(id) {
  if (!components.isChessId(id)) return false;
  const parsed = components.parseCustomId(id);
  return Boolean(parsed && BUTTON_HANDLERS[parsed.action]);
}

function isChessModal(id) {
  if (!components.isChessId(id)) return false;
  const parsed = components.parseCustomId(id);
  return Boolean(parsed && parsed.action === components.ACTIONS.MOVE);
}

function isChessSelect(id) {
  if (!components.isChessId(id)) return false;
  const parsed = components.parseCustomId(id);
  return Boolean(parsed && parsed.action === components.ACTIONS.LEGAL);
}

async function handleButton(interaction) {
  const parsed = components.parseCustomId(interaction.customId);
  const handler = parsed && BUTTON_HANDLERS[parsed.action];
  if (!handler) return false;
  try {
    await handler(interaction, parsed.args);
  } catch (error) {
    await replyError(interaction, error.message || 'Terjadi kesalahan pada pertandingan.');
  }
  return true;
}

async function handleModal(interaction) {
  const parsed = components.parseCustomId(interaction.customId);
  if (!parsed || parsed.action !== components.ACTIONS.MOVE) return false;
  try {
    await onMoveSubmit(interaction, parsed.args[0]);
  } catch (error) {
    await replyError(interaction, error.message || 'Terjadi kesalahan saat memproses langkah.');
  }
  return true;
}

async function handleSelect(interaction) {
  const parsed = components.parseCustomId(interaction.customId);
  if (!parsed || parsed.action !== components.ACTIONS.LEGAL) return false;
  try {
    await onLegalSelect(interaction, parsed.args[0]);
  } catch (error) {
    await replyError(interaction, error.message || 'Terjadi kesalahan saat membaca langkah legal.');
  }
  return true;
}

module.exports = {
  boardFor,
  gamePayload,
  rememberMessage,
  isChessButton,
  isChessModal,
  isChessSelect,
  handleButton,
  handleModal,
  handleSelect,
};
