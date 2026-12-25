// Penjaga status channel voice yang dikunci: setiap kali status berubah
// (termasuk oleh bot lain seperti pemutar musik), teks tersimpan dipasang ulang.
//
// discord.js 14.27 belum punya event `voiceChannelStatusUpdate`, jadi paket
// gateway mentah `VOICE_CHANNEL_STATUS_UPDATE` yang dibaca lewat Events.Raw.
const { Routes } = require('discord.js');
const storage = require('../utils/voiceStatusStorage');

const EVENT = 'VOICE_CHANNEL_STATUS_UPDATE';
// Jeda minimum antar pemasangan ulang per channel. Tanpa ini, dua bot yang
// sama-sama mengunci status bisa saling menimpa tanpa henti.
const MIN_INTERVAL_MS = 1000;
// Setelah sebanyak ini pemasangan ulang dalam satu menit, penjagaan channel
// dihentikan supaya tidak jadi perang bot. Kunci tetap tersimpan; perintah
// berikutnya mengaktifkannya lagi.
const WAR_LIMIT = 10;
const WAR_WINDOW_MS = 60 * 1000;

const state = new Map();

function stateOf(channelId) {
  let entry = state.get(channelId);
  if (!entry) {
    // `lastAt` negatif tak hingga: perubahan pertama tidak pernah kena jeda.
    entry = { lastAt: Number.NEGATIVE_INFINITY, attempts: [], timer: null, disabled: false };
    state.set(channelId, entry);
  }
  return entry;
}

// Dipanggil saat perintah berhasil: hapus status "perang" dan batas waktu.
function arm(channelId) {
  if (channelId) state.delete(channelId);
}

function needsRestore(lock, status) {
  if (!lock) return false;
  return String(status ?? '') !== lock.text;
}

async function push(client, channelId, text) {
  await client.rest.put(Routes.channelVoiceStatus(channelId), { body: { status: text || null } });
}

function recentAttempts(entry, now) {
  entry.attempts = entry.attempts.filter(at => now - at < WAR_WINDOW_MS);
  return entry.attempts;
}

async function restore(client, lock) {
  const entry = stateOf(lock.channelId);
  if (entry.disabled) return { skipped: 'disabled' };
  const now = Date.now();
  if (recentAttempts(entry, now).length >= WAR_LIMIT) {
    entry.disabled = true;
    console.warn(`[VoiceStatus] #${lock.channelId} berhenti dijaga: terlalu banyak perubahan (kemungkinan bentrok dengan bot lain).`);
    return { skipped: 'disabled' };
  }
  const wait = entry.lastAt + MIN_INTERVAL_MS - now;
  if (wait > 0) {
    if (!entry.timer) {
      entry.timer = setTimeout(() => {
        entry.timer = null;
        restore(client, lock).catch(e => console.error('[VoiceStatus] retry:', e.message));
      }, wait);
      entry.timer.unref?.();
    }
    return { scheduled: true };
  }
  entry.lastAt = Date.now();
  entry.attempts.push(entry.lastAt);
  await push(client, lock.channelId, lock.text);
  return { restored: true, channelId: lock.channelId, text: lock.text };
}

async function handlePacket(client, packet) {
  if (!packet || packet.t !== EVENT) return null;
  const data = packet.d || {};
  if (!data.guild_id || !data.id) return null;
  const lock = storage.getLock(data.guild_id, data.id);
  // Status sama dengan yang dikunci berarti perubahan itu berasal dari kita
  // sendiri; tidak ada yang perlu dipasang ulang. Penghitung bentrok sengaja
  // TIDAK direset di sini: saat berperang dengan bot lain, tiap tulisan kita
  // diikuti perubahan balik, jadi mereset di sini akan mematikan jeda minimum.
  if (!needsRestore(lock, data.status)) return null;
  return restore(client, lock);
}

// Dipakai saat bot start: kunci yang tersimpan dipasang lagi, karena status
// channel bisa hilang saat bot mati.
async function restoreAll(client) {
  const locks = storage.allLocks();
  for (const lock of locks) {
    try {
      await push(client, lock.channelId, lock.text);
    } catch (error) {
      console.error(`[VoiceStatus] gagal memulihkan #${lock.channelId}:`, error?.message || error);
    }
  }
  return locks.length;
}

module.exports = {
  handlePacket, restoreAll, arm, needsRestore, push,
  EVENT, MIN_INTERVAL_MS, WAR_LIMIT, WAR_WINDOW_MS,
};
