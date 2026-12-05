// Semua pesan bot yang berisi embed/komponen ditandai kedaluwarsa setelah
// 5 menit: komponen/tombol dihapus dan pesan diberi label "⌛ Kedaluwarsa".
// Pesan pinned dikecualikan.
const { MessageFlags } = require('discord.js');

const DEFAULT_EXPIRE_MS = Math.max(1, Number(process.env.BOT_MESSAGE_EXPIRE_MINUTES || 5)) * 60 * 1000;

function shouldExpire(message) {
  if (!message) return false;
  if (message.pinned) return false;
  if (message.author?.id !== message.client?.user?.id) return false;
  return Boolean((message.embeds?.length || 0) > 0 || (message.components?.length || 0) > 0);
}

async function expire(message) {
  try {
    if (message.embeds?.length) {
      const embeds = message.embeds.map(embed => {
        const data = typeof embed.toJSON === 'function' ? embed.toJSON() : { ...embed };
        const footerText = data.footer?.text ? `${data.footer.text} • ⌛ Kedaluwarsa` : '⌛ Kedaluwarsa';
        return { ...data, footer: { ...(data.footer || {}), text: footerText } };
      });
      await message.edit({ embeds, components: [] });
      return true;
    }
    if (message.components?.length) {
      const data = typeof message.toJSON === 'function' ? message.toJSON() : message;
      const strip = nodes => (nodes || [])
        .filter(node => node && node.type !== 1 && node.type !== 2)
        .map(node => (Array.isArray(node.components) ? { ...node, components: strip(node.components) } : node));
      const components = strip(data.components || []);
      const container = components.find(component => component.type === 17);
      if (container) {
        container.components = [
          ...(container.components || []),
          { type: 14, spacing: 1, divider: true },
          { type: 10, content: '-# ⌛ Kedaluwarsa' },
        ];
      }
      await message.edit({ components, flags: MessageFlags.IsComponentsV2 });
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function schedule(message, expireMs = DEFAULT_EXPIRE_MS) {
  if (!shouldExpire(message)) return false;
  const created = Number(message.createdTimestamp) || Date.now();
  const remaining = Math.max(0, expireMs - (Date.now() - created));
  const timer = setTimeout(() => { expire(message).catch(() => {}); }, remaining);
  timer.unref?.();
  return true;
}

module.exports = { DEFAULT_EXPIRE_MS, shouldExpire, expire, schedule };
