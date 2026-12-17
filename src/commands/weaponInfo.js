// Info senjata versi 100% (quality tertinggi).
const data = require('../data/battleData');

function statAt(range, quality) {
  if (!Array.isArray(range) || !range.length) return 0;
  const q = Math.min(100, Math.max(0, Number(quality) || 0)) / 100;
  const min = Number(range[0]) || 0;
  const max = Number(range[1] ?? range[0]) || 0;
  return Math.round(min + (max - min) * q);
}

function resolveWeapon(arg) {
  const text = String(arg || '').trim();
  if (!text) return null;
  return data.weapons().find(w => String(w.id) === text || String(w.lucyId) === text)
    || data.findWeapon(text)
    || null;
}

function weaponInfo(weapon) {
  const quality = 100;
  const buffs = (weapon.buffList || [])
    .map(id => data.buffById(id))
    .filter(Boolean)
    .map(buff => ({
      name: buff.name,
      debuff: Boolean(buff.debuff),
      values: (buff.qualityList || []).map(range => statAt(range, quality)),
      note: buff.note || '',
      damageReduction: buff.damageReduction,
      healReduction: buff.healReduction,
      wpDrain: buff.wpDrain,
    }));
  return {
    id: weapon.id,
    lucyId: weapon.lucyId ?? null,
    name: weapon.name,
    aliases: weapon.aliases || [],
    type: weapon.type || null,
    emoji: (weapon.emojis || [])[weapon.emojis.length - 1] || null,
    stats: (weapon.qualityList || []).map(range => statAt(range, quality)),
    manaCost: weapon.manaRange ? statAt(weapon.manaRange, quality) : 0,
    passiveCount: weapon.passiveCount || 0,
    ability: weapon.ability || null,
    abilityNote: weapon.abilityNote || '',
    buffs,
  };
}

function formatWeapon(weapon) {
  const info = weaponInfo(weapon);
  const lines = [
    `${info.emoji || '⚔️'} **${info.name}** (ID \`${info.id}\`${info.lucyId ? ` • Lucy \`${info.lucyId}\`` : ''})`,
    `**Alias:** ${info.aliases.length ? info.aliases.map(a => '`' + a + '`').join(', ') : '-'}`,
    `**Tipe:** ${info.type || '-'} • **Stat:** ${info.stats.length} • **Slot pasif:** ${info.passiveCount}`,
    `**Biaya WP (100%):** ${info.manaCost}`,
  ];
  if (info.stats.length) lines.push(`**Stat (100%):** ${info.stats.map((v, i) => `${i + 1}=${v}`).join(' • ')}`);
  if (info.ability) {
    lines.push(`**Ability:** \`${info.ability.kind}\`${info.ability.stat ? ` • stat \`${info.ability.stat}\`` : ''}${info.ability.duration ? ` • ${info.ability.duration} turn` : ''}${info.ability.costPerTurn ? ' • bayar WP/turn' : ''}`);
  }
  if (info.abilityNote) lines.push(`> ${info.abilityNote}`);
  for (const buff of info.buffs) {
    lines.push(`**${buff.debuff ? 'Debuff' : 'Buff'}: ${buff.name}**${buff.values.length ? ` — ${buff.values.join(' / ')}` : ''}`);
    if (buff.note) lines.push(`> ${buff.note}`);
  }
  return lines.join('\n');
}

async function handleWeaponCommand(message, args = [], deps = {}) {
  const reply = deps.send || (text => message.reply({ content: text, allowedMentions: { repliedUser: false } }));
  const weapon = resolveWeapon(args[0]);
  if (!weapon) return reply('❌ Senjata tidak ditemukan. Contoh: `d w 133` atau `d w witching hour`.');
  return reply(formatWeapon(weapon));
}

module.exports = { handleWeaponCommand, resolveWeapon, weaponInfo, formatWeapon, statAt };
