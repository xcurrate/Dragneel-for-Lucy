// `d names [@user|ID]` — riwayat username + nama server (per server) dalam V2.
const { ContainerBuilder, TextDisplayBuilder, MessageFlags, PermissionFlagsBits } = require('discord.js');
const store = require('../utils/nameHistoryStorage');

function userIdFromArg(message, arg) {
  const mention = /^<@!?(\d{17,20})>$/.exec(String(arg || ''));
  if (mention) return mention[1];
  const id = /^(\d{17,20})$/.exec(String(arg || ''));
  return id ? id[1] : null;
}

async function handleNameHistoryCommand(message, args, prefix, deps = {}) {
  const send = deps.send || ((m, payload) => m.reply(payload));
  const argId = userIdFromArg(message, args[0]);
  const targetId = argId || message.author.id;
  const isSelf = targetId === message.author.id;
  const isAdmin = message.member?.permissions?.has?.(PermissionFlagsBits.ManageGuild) || deps.isAdmin?.(message);
  const isDev = deps.isDeveloper?.(message);
  if (!isSelf && !isAdmin && !isDev) {
    return send(message, { content: 'Kamu hanya bisa melihat riwayat namamu sendiri. Admin server/developer bisa melihat orang lain.' });
  }

  let username = null;
  try { username = (await message.client?.users?.fetch?.(targetId))?.username || null; } catch { username = null; }
  const rows = store.getHistory(message.guildId, targetId);
  const shown = rows.slice(-50);
  const lines = shown.length
    ? shown.map(row => {
      const label = row.type === 'username' ? 'Username' : 'Nama server';
      return '**' + label + '** — `' + row.value + '`\n<t:' + Math.floor(row.first_seen / 1000) + ':f> → <t:' + Math.floor(row.last_seen / 1000) + ':f>';
    }).join('\n')
    : '_Belum ada riwayat nama di server ini._';

  const container = new ContainerBuilder().setAccentColor(0x5865F2);
  container.addTextDisplayComponents(new TextDisplayBuilder().setContent([
    '## 🏷️ Riwayat Nama — ' + (username || '<@' + targetId + '>'),
    lines,
    '',
    '-# ' + rows.length + ' entri' + (rows.length > shown.length ? ' (menampilkan ' + shown.length + ' terbaru)' : '') + ' • server ini',
  ].join('\n')));
  return send(message, { components: [container], flags: MessageFlags.IsComponentsV2 });
}

module.exports = { handleNameHistoryCommand, userIdFromArg };
