// Semua pesan bot yang berisi embed/komponen kedaluwarsa (dihapus) setelah
// 5 menit. Pesan pinned dikecualikan supaya panel penting tidak hilang.
const DEFAULT_EXPIRE_MS = Math.max(1, Number(process.env.BOT_MESSAGE_EXPIRE_MINUTES || 5)) * 60 * 1000;

function shouldExpire(message) {
  if (!message) return false;
  if (message.pinned) return false;
  if (message.author?.id !== message.client?.user?.id) return false;
  return Boolean((message.embeds?.length || 0) > 0 || (message.components?.length || 0) > 0);
}

function schedule(message, expireMs = DEFAULT_EXPIRE_MS) {
  if (!shouldExpire(message)) return false;
  const created = Number(message.createdTimestamp) || Date.now();
  const remaining = Math.max(0, expireMs - (Date.now() - created));
  const timer = setTimeout(() => {
    message.delete().catch(() => {});
  }, remaining);
  timer.unref?.();
  return true;
}

module.exports = { DEFAULT_EXPIRE_MS, shouldExpire, schedule };
