// Blueprint tim = komposisi inline yang dipakai `d sim`, mis.
//   snail sword crit mtap, snail Aegis 100,50 sac 10,10
// Modul ini menghubungkan tim tersimpan dengan format tersebut.
const data = require('../data/battleData');
const passiveData = require('../data/passiveData');
const dexStore = require('./animalDexStorage');
const { findAnimal } = require('./simParser');

function aliasOf(entry) {
  return entry?.aliases?.[0] || String(entry?.name || '').toLowerCase();
}

function qualityText(quality) {
  return Array.isArray(quality) ? quality.join(',') : String(quality);
}

// Quality 100 (Fabled) adalah default parser. Menuliskannya hanya membuat
// blueprint lebih panjang tanpa mengubah hasil.
function isDefaultQuality(quality) {
  const values = Array.isArray(quality) ? quality : [quality];
  return values.length > 0 && values.every(value => Number(value) === data.DEFAULT_QUALITY);
}

// Nama pet yang ditulis di blueprint: dari dex, kunci hewan, atau label slot.
// Satu token saja, karena spasi akan dipecah tokenizer parser.
function petNameOf(slot) {
  const animal = slot.animalKey ? dexStore.resolveAnimal(slot.animalKey) : null;
  const name = animal?.name || slot.animalKey || slot.label;
  if (!name || /\s/.test(String(name))) return null;
  return String(name);
}

// Slot tanpa stat eksplisit butuh pet yang dikenal parser; slot dengan stat
// eksplisit cukup label, jadi nama pet boleh belum ada di data battle/dex.
function knownPetName(slot) {
  const name = petNameOf(slot);
  return name && findAnimal(name) ? name : null;
}

function teamToBlueprint(team) {
  const slots = [...(team?.slots || [])].sort((a, b) => a.slot - b.slot);
  if (!slots.length) return { error: 'Tim ini belum punya slot untuk diekspor.' };

  const units = [];
  for (const slot of slots) {
    // Slot stat manual/final tetap menyebut pet-nya supaya blueprint bisa
    // dikenali lagi; parser memakai nama itu sebagai label karena statnya
    // ditulis eksplisit.
    const petName = petNameOf(slot);
    const pet = petName ? ` ${petName}` : '';
    let text;
    if (slot.custom) {
      const c = slot.custom;
      text = `${slot.level || data.DEFAULT_LEVEL}${pet} ${c.hp},${c.att},${c.pr},${c.wp},${c.mag},${c.mr}`;
    } else if (slot.finalStats) {
      const f = slot.finalStats;
      text = `${slot.level || data.DEFAULT_LEVEL}${pet} ~${f.hpCurrent ?? f.hp}/${f.hp},${f.att},${f.pr},${f.wp},${f.mag},${f.mr}`;
    } else {
      const known = knownPetName(slot);
      if (!known) {
        return { error: `Slot ${slot.slot} memakai nama hewan yang tidak dikenal; blueprint hanya mendukung hewan dari data battle atau dex.` };
      }
      text = `${slot.level || data.DEFAULT_LEVEL} ${known}`;
    }
    if (slot.weaponId) {
      const weapon = data.weapons().find(w => w.id === slot.weaponId);
      if (!weapon) return { error: `Slot ${slot.slot}: senjata #${slot.weaponId} tidak dikenal.` };
      text += ` ${aliasOf(weapon)}`;
      if (slot.weaponQuality != null && !isDefaultQuality(slot.weaponQuality)) {
        text += ` ${qualityText(slot.weaponQuality)}`;
      }

      for (const raw of slot.passives || []) {
        const passive = typeof raw === 'object' ? raw : { id: raw };
        const def = passiveData.get(passive.id);
        if (!def) return { error: `Slot ${slot.slot}: pasif #${passive.id} tidak dikenal.` };
        text += ` ${aliasOf(def)}`;
        if (passive.quality != null && !isDefaultQuality(passive.quality)) {
          text += ` ${qualityText(passive.quality)}`;
        }
      }
    } else if (slot.passives?.length) {
      return { error: `Slot ${slot.slot} punya pasif tanpa senjata.` };
    }
    units.push(text);
  }
  return { blueprint: units.join(', ') };
}

// Spec hasil parseInlineSide → payload setSlot. Hewan yang ada di dex disimpan
// sebagai animalKey; kalau belum tertangkap, koefisien dari data battle dipakai
// sebagai stat manual supaya blueprint tetap bisa dipakai.
function specsToSlots(specs) {
  return specs.map(spec => {
    const dexAnimal = spec.animal ? dexStore.resolveAnimal(spec.animal.name) : null;
    const payload = {
      level: spec.level,
      label: spec.animal?.name || spec.label || null,
      weaponId: spec.weapon?.id ?? null,
      weaponQuality: spec.weapon?.quality ?? null,
      passives: spec.weapon?.passives ?? null,
    };
    if (spec.finalStats) payload.finalStats = spec.finalStats;
    else if (dexAnimal) payload.animalKey = dexAnimal.nameKey;
    else payload.custom = spec.coeffs;
    return payload;
  });
}

module.exports = { teamToBlueprint, specsToSlots, qualityText, aliasOf, isDefaultQuality };
