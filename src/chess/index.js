// Dragneel Chess — entry point.
//
// Perintah `/chess` (PvP, PvE, profil, leaderboard, riwayat), routing tombol/
// select/modal, dan pemulihan pertandingan setelah restart. Modul lain di folder
// ini tidak tahu soal Discord selain lewat components.js dan interactions.js.

const { MessageFlags, SlashCommandBuilder } = require('discord.js');
const { appEmoji } = require('../services/appEmoji');
const NO = appEmoji.emoji('ui_no', '❌');
const BOT = appEmoji.emoji('chess_bot', '🤖');
const { DEFAULT_TIME_MODE, DIFFICULTIES, LEADERBOARD_SIZE, TIMER } = require('./config');
const ai = require('./ai');
const components = require('./components');
const database = require('./database');
const interactions = require('./interactions');
const manager = require('./manager');
const profileCard = require('./profileCard');
const ranking = require('./ranking');
const timer = require('./timer');

const EPHEMERAL = MessageFlags.Ephemeral;

const COLOR_CHOICES = [
  { name: 'Putih', value: 'white' },
  { name: 'Hitam', value: 'black' },
  { name: 'Acak', value: 'random' },
];

const DIFFICULTY_CHOICES = Object.entries(DIFFICULTIES).map(([value, options]) => ({ name: options.label, value }));

const TIME_CHOICES = [
  { name: '10+0 (10 menit)', value: 'blitz' },
  { name: 'Tanpa batas', value: 'unlimited' },
];

const data = new SlashCommandBuilder()
  .setName('chess')
  .setDescription('Dragneel Chess: PvP, PvE melawan Stockfish, profil, dan leaderboard')
  .addSubcommand(sub => sub
    .setName('play')
    .setDescription('Tantang pemain lain (PvP)')
    .addUserOption(option => option.setName('opponent').setDescription('Pemain yang ditantang').setRequired(true))
    .addStringOption(option => option.setName('color').setDescription('Warna kamu (default acak)').addChoices(...COLOR_CHOICES))
    .addStringOption(option => option.setName('time').setDescription('Mode waktu (default 10+0)').addChoices(...TIME_CHOICES)))
  .addSubcommand(sub => sub
    .setName('ai')
    .setDescription('Main melawan Stockfish (PvE)')
    .addStringOption(option => option.setName('difficulty').setDescription('Tingkat kesulitan').setRequired(true).addChoices(...DIFFICULTY_CHOICES))
    .addStringOption(option => option.setName('color').setDescription('Warna kamu (default putih)').addChoices(...COLOR_CHOICES.filter(choice => choice.value !== 'random')))
    .addStringOption(option => option.setName('time').setDescription('Mode waktu (default 10+0)').addChoices(...TIME_CHOICES)))
  .addSubcommand(sub => sub
    .setName('profile')
    .setDescription('Statistik catur seorang pemain')
    .addUserOption(option => option.setName('user').setDescription('Pemain yang dilihat (default kamu)')))
  .addSubcommand(sub => sub
    .setName('leaderboard')
    .setDescription('Leaderboard catur global'))
  .addSubcommand(sub => sub
    .setName('history')
    .setDescription('Riwayat pertandingan catur')
    .addUserOption(option => option.setName('user').setDescription('Pemain yang dilihat (default kamu)')));

async function replyEphemeral(interaction, content) {
  await interaction.reply({ content, flags: EPHEMERAL });
}

async function playCommand(interaction) {
  const opponent = interaction.options.getUser('opponent', true);
  const color = interaction.options.getString('color') || 'random';
  const timeMode = interaction.options.getString('time') || DEFAULT_TIME_MODE;
  if (opponent.bot) return replyEphemeral(interaction, NO + ' Kamu tidak bisa menantang bot. Untuk melawan Stockfish gunakan `/chess ai`.');
  if (opponent.id === interaction.user.id) return replyEphemeral(interaction, NO + ' Kamu tidak bisa menantang dirimu sendiri.');

  let challenge;
  try {
    challenge = manager.createChallenge({
      challengerId: interaction.user.id,
      opponentId: opponent.id,
      color,
      timeMode,
      guildId: interaction.guildId,
      channelId: interaction.channelId,
    });
  } catch (error) {
    return replyEphemeral(interaction, NO + ' ' + error.message);
  }

  const message = await interaction.reply({
    content: opponent.toString(),
    embeds: [components.challengeEmbed(challenge)],
    components: components.challengeRows(challenge),
    fetchReply: true,
  });
  challenge.messageId = message.id;
  challenge.channelId = interaction.channelId;
  return true;
}

async function aiCommand(interaction) {
  const difficulty = interaction.options.getString('difficulty') || 'medium';
  const color = interaction.options.getString('color') || 'white';
  const timeMode = interaction.options.getString('time') || DEFAULT_TIME_MODE;
  if (!ai.isAvailable()) {
    return replyEphemeral(interaction, [
      NO + ' Stockfish belum terpasang di server ini, jadi mode PvE belum bisa dipakai.',
      'Pasang Stockfish lalu set environment variable `STOCKFISH_PATH` ke executable-nya (contoh `/usr/games/stockfish`).',
      'Mode PvP tetap bisa dimainkan dengan `/chess play`.',
    ].join('\n'));
  }

  let game;
  try {
    game = manager.createPve({ userId: interaction.user.id, difficulty, color, timeMode, channelId: interaction.channelId });
  } catch (error) {
    return replyEphemeral(interaction, NO + ' ' + error.message);
  }

  const message = await interaction.reply({ ...interactions.gamePayload(game), fetchReply: true });
  database.updateGame(game.game_id, { message_id: message.id, channel_id: interaction.channelId });

  if (manager.aiSide(game) === 'white') {
    const aiTurn = await manager.playAiTurn(game.game_id);
    if (aiTurn?.game) {
      await message.edit(interactions.gamePayload(aiTurn.game, {
        note: aiTurn.move ? BOT + ' Stockfish: ' + aiTurn.move.san : undefined,
      }));
    }
  }
  return true;
}

async function profileCommand(interaction) {
  const target = interaction.options.getUser('user');
  const user = target || interaction.user;
  // Member memberi nickname dan avatar server; getUser() hanya profil global.
  const getMember = interaction.options.getMember;
  const member = (target && typeof getMember === 'function' ? getMember.call(interaction.options, 'user') : null)
    || (target ? null : interaction.member)
    || null;
  const profile = ranking.profile(user.id);
  await interaction.reply(await profileCard.profileMessage(user, profile, ranking.recentResults(user.id), { member }));
  return true;
}

async function leaderboardCommand(interaction) {
  const rows = ranking.leaderboard(LEADERBOARD_SIZE);
  await interaction.reply({ embeds: [components.leaderboardEmbed(rows)] });
  return true;
}

async function historyCommand(interaction) {
  const user = interaction.options.getUser('user') || interaction.user;
  const total = database.countGamesForUser(user.id);
  const games = database.listGamesForUser(user.id, 10, 0);
  await interaction.reply({
    embeds: [components.matchHistoryEmbed(games, { user, page: 0, totalPages: Math.max(1, Math.ceil(total / 10)), total })],
  });
  return true;
}

async function execute(interaction) {
  const subcommand = interaction.options.getSubcommand();
  if (subcommand === 'play') return playCommand(interaction);
  if (subcommand === 'ai') return aiCommand(interaction);
  if (subcommand === 'profile') return profileCommand(interaction);
  if (subcommand === 'leaderboard') return leaderboardCommand(interaction);
  if (subcommand === 'history') return historyCommand(interaction);
  return replyEphemeral(interaction, 'Subcommand tidak dikenal.');
}

// Notifier dipakai timer/recovery: saat timeout atau langkah AI terjadi tanpa
// interaksi, pesan game tetap diperbarui lewat channel + message id tersimpan.
function attach(client) {
  if (!client) return;
  manager.setNotifier(async ({ game }) => {
    if (!game?.channel_id || !game?.message_id) return;
    const channel = await client.channels.fetch(game.channel_id).catch(() => null);
    if (!channel?.messages) return;
    const message = await channel.messages.fetch(game.message_id).catch(() => null);
    if (!message) return;
    await message.edit(interactions.gamePayload(game));
  });
  timer.start(() => manager.tick(), TIMER.tickMs);
  manager.recover().catch(error => console.error('[Chess] recover:', error.message));
}

function detach() {
  timer.stop();
  manager.setNotifier(null);
}

module.exports = {
  data,
  execute,
  start: attach,
  stop: detach,
  isChessButton: interactions.isChessButton,
  isChessModal: interactions.isChessModal,
  isChessSelect: interactions.isChessSelect,
  handleButton: interactions.handleButton,
  handleModal: interactions.handleModal,
  handleSelect: interactions.handleSelect,
  // Diekspos untuk tes dan pemakaian lain (mis. dashboard nanti).
  manager,
  database,
  ranking,
  components,
  interactions,
};
