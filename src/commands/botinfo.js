// `/botinfo` — status lengkap Dragneel: koneksi, statistik, performa, dan
// kesehatan layanan. Angka dikumpulkan `services/botStatus`; perintah ini hanya
// mengurus alur interaksi Discord.
const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { matchPrefix } = require('../utils/storage');
const botStatus = require('../services/botStatus');

// Padanan prefix dari `/botinfo`: `<prefix> botinfo`, plus alias pendek.
const PREFIX_ALIASES = ['botinfo', 'bi', 'botstatus'];

const data = new SlashCommandBuilder()
  .setName('botinfo')
  .setDescription('Status Dragneel: koneksi, statistik, performa, dan kesehatan layanan');

async function execute(interaction) {
  try {
    await interaction.deferReply();
    const metrics = await botStatus.collectMetrics({ client: interaction.client });
    await interaction.editReply({
      embeds: [botStatus.buildStatusEmbed(metrics)],
      components: [botStatus.buildRefreshRow()],
    });
  } catch (error) {
    console.error('[BotInfo]', error.message);
    const payload = { content: 'Gagal mengambil status bot. Coba lagi sebentar lagi.' };
    if (interaction.deferred || interaction.replied) {
      await interaction.editReply(payload).catch(() => {});
    } else {
      await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral }).catch(() => {});
    }
  }
}

// `<prefix> botinfo` — panel yang sama dengan versi slash, termasuk tombol
// Refresh Status (routing tombolnya global di `index.js`).
function parsePrefixInput(content, prefix) {
  const matched = matchPrefix(content, prefix);
  if (matched === null) return null;
  const parts = matched.trim().split(/\s+/);
  if (!PREFIX_ALIASES.includes((parts[0] || '').toLowerCase())) return null;
  return { args: parts.slice(1) };
}

async function handlePrefix(message, { send } = {}) {
  const reply = send || (payload => message.reply(payload));
  try {
    const metrics = await botStatus.collectMetrics({ client: message.client });
    return reply({
      embeds: [botStatus.buildStatusEmbed(metrics)],
      components: [botStatus.buildRefreshRow()],
    });
  } catch (error) {
    console.error('[BotInfo] prefix:', error.message);
    return reply({ content: 'Gagal mengambil status bot. Coba lagi sebentar lagi.' });
  }
}

module.exports = {
  data,
  execute,
  parsePrefixInput,
  handlePrefix,
  PREFIX_ALIASES,
  isButton: botStatus.isButton,
  handleButton: botStatus.handleButton,
};
