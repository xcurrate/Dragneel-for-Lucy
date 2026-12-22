// `/botinfo` — status lengkap Dragneel: koneksi, statistik, performa, dan
// kesehatan layanan. Angka dikumpulkan `services/botStatus`; perintah ini hanya
// mengurus alur interaksi Discord.
const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const botStatus = require('../services/botStatus');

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

module.exports = { data, execute, isButton: botStatus.isButton, handleButton: botStatus.handleButton };
