// `d first [channel]` — kirim link "jump" ke pesan pertama di channel/thread.
const { resolveChannel } = require('./messageDump');

function snowflakeFromMs(ms) {
  const value = (BigInt(Math.max(0, Math.floor(ms))) - 1420070400000n) << 22n;
  return value > 0n ? value.toString() : '0';
}

function batchSize(batch) {
  if (!batch) return 0;
  if (typeof batch.size === 'number') return batch.size;
  return [...batch.values()].length;
}

async function fetchFirstMessage(channel) {
  const tryFetch = after => channel.messages.fetch({ limit: 100, after }).catch(() => null);
  let batch = await tryFetch('0');
  if (!batchSize(batch)) {
    batch = await tryFetch(snowflakeFromMs(Number(channel.createdTimestamp) || 0));
  }
  if (!batchSize(batch)) return null;
  const list = [...batch.values()].sort((a, b) => a.createdTimestamp - b.createdTimestamp);
  return list[0] || null;
}

async function handleFirstCommand(message, args, prefix) {
  let channel = message.channel;
  if (args[0]) {
    channel = await resolveChannel(message, args[0]);
    if (!channel) {
      return message.reply({ content: 'Channel tidak ditemukan. Pakai `#channel`, `<#ID>`, atau ID.', allowedMentions: { parse: [] } });
    }
  }
  if (!channel?.isTextBased?.()) {
    return message.reply({ content: 'Channel itu bukan channel teks.', allowedMentions: { parse: [] } });
  }
  const first = await fetchFirstMessage(channel).catch(() => null);
  if (!first) {
    return message.reply({ content: 'Tidak ada pesan di channel itu.', allowedMentions: { parse: [] } });
  }
  const url = 'https://discord.com/channels/' + message.guildId + '/' + channel.id + '/' + first.id;
  return message.reply({
    content: '⏮️ Pesan pertama di <#' + channel.id + '>: ' + url,
    allowedMentions: { parse: [] },
  });
}

module.exports = { handleFirstCommand, fetchFirstMessage, snowflakeFromMs, batchSize };
