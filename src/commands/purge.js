// Hapus pesan massal: `d purge [jumlah] [@user|ID] [--bots|--humans]`.
// bulkDelete hanya untuk pesan < 14 hari; sisanya dihapus satu per satu.
const { PermissionFlagsBits } = require('discord.js');

const MAX = 100;
const TWO_WEEKS = 14 * 24 * 60 * 60 * 1000;

function parseArgs(args = []) {
  let count = 50;
  let user = null;
  let mode = 'all';
  for (const raw of args) {
    const text = String(raw);
    const mention = /^<@!?(\d{17,20})>$/.exec(text);
    if (mention) { user = mention[1]; continue; }
    if (/^\d{1,3}$/.test(text)) { count = Math.min(MAX, Math.max(1, Number(text))); continue; }
    if (/^\d{17,20}$/.test(text)) { user = text; continue; }
    const flag = text.toLowerCase().replace(/^--?/, '');
    if (['bot', 'bots', 'botonly'].includes(flag)) mode = 'bots';
    else if (['human', 'humans', 'useronly'].includes(flag)) mode = 'humans';
  }
  return { count, user, mode };
}

function matches(message, filter) {
  if (filter.user) return message.author.id === filter.user;
  if (filter.mode === 'bots') return message.author.bot;
  if (filter.mode === 'humans') return !message.author.bot;
  return true;
}

async function handlePurge(message, args = [], deps = {}) {
  const isDeveloper = deps.isDeveloper || (() => false);
  const canManage = message.member?.permissions?.has(PermissionFlagsBits.ManageMessages);
  if (!canManage && !isDeveloper(message)) {
    return message.reply({ content: '❌ Butuh izin **Manage Messages** (atau developer bot).', allowedMentions: { repliedUser: false } });
  }
  const filter = parseArgs(args);
  const fetched = await message.channel.messages.fetch({ limit: Math.min(MAX, filter.count + 20) }).catch(() => null);
  if (!fetched) return message.reply('❌ Gagal mengambil pesan channel.');
  const targets = [...fetched.values()]
    .filter(item => item.id !== message.id && matches(item, filter))
    .sort((a, b) => b.createdTimestamp - a.createdTimestamp)
    .slice(0, filter.count);
  if (!targets.length) return message.reply({ content: 'Tidak ada pesan yang cocok.', allowedMentions: { repliedUser: false } });

  const now = Date.now();
  const recent = targets.filter(item => now - item.createdTimestamp < TWO_WEEKS);
  const older = targets.filter(item => now - item.createdTimestamp >= TWO_WEEKS);
  let deleted = 0;
  if (recent.length) {
    const result = await message.channel.bulkDelete(recent, true).catch(() => null);
    deleted += result?.size || 0;
  }
  for (const item of older) {
    if (await item.delete().then(() => true).catch(() => false)) deleted += 1;
  }
  const label = filter.user ? `<@${filter.user}>` : filter.mode === 'bots' ? 'bot' : filter.mode === 'humans' ? 'user' : 'semua';
  return message.channel.send(`🧹 Menghapus **${deleted}** pesan (${label}).`);
}

module.exports = { handlePurge, parseArgs, matches };
