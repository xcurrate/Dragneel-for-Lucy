// Kirim pesan kustom ke channel: konten, embed, atau Components V2 (termasuk
// select menu / tombol) dari JSON mentah (mis. hasil "Copy JSON").
const storage = require('../utils/customMessageStorage');

function parsePayload(input) {
  // Terima JSON mentah atau yang dibungkus code block (```json ... ```).
  const text = String(input || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  let raw;
  try { raw = JSON.parse(text); } catch { return { error: 'JSON tidak valid.' }; }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { error: 'JSON harus berupa objek.' };
  const payload = {};
  if (typeof raw.content === 'string') payload.content = raw.content;
  if (Array.isArray(raw.embeds) && raw.embeds.length) payload.embeds = raw.embeds;
  if (Array.isArray(raw.components) && raw.components.length) payload.components = raw.components;
  if (!payload.content && !payload.embeds && !payload.components) {
    return { error: 'Tidak ada content/embeds/components.' };
  }
  return { payload };
}

function save(name, payload) { return storage.set(name, payload); }
function get(name) { return storage.get(name); }
function list() { return storage.list(); }
function remove(name) { return storage.remove(name); }

module.exports = { parsePayload, save, get, list, remove };
