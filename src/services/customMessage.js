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

// Komponen V2 (Container/Section/TextDisplay/Separator/MediaGallery) wajib
// dikirim dengan flag IS_COMPONENTS_V2 (32768).
const V2_TYPES = new Set([9, 10, 12, 14, 17]);
function buildPayload(payload) {
  const components = Array.isArray(payload.components) ? payload.components : [];
  const hasV2 = components.some(component => V2_TYPES.has(Number(component?.type)));
  if (!hasV2) return payload;
  const out = { ...payload, flags: (Number(payload.flags) || 0) | (1 << 15) };
  if (!payload.content) delete out.content;
  return out;
}

function save(name, payload) { return storage.set(name, payload); }
function get(name) { return storage.get(name); }
function list() { return storage.list(); }
function remove(name) { return storage.remove(name); }

module.exports = { parsePayload, buildPayload, save, get, list, remove };
