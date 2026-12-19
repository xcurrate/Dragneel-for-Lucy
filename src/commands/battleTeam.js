// Perintah tim kustom untuk simulasi battle.
//
// Semua perintah memakai prefix server (`d` bawaan) dan hanya menyentuh data
// milik user yang menjalankannya; tim berlaku global, sama di server mana pun:
//   dteam list                  daftar tim
//   dteam new <nama>            buat tim
//   dteam pick <nama>           jadikan tim aktif
//   dteam show [nama]           lihat isi tim
//   dteam del <nama>            hapus tim
//   dteam rename <lama> <baru>  ganti nama
//   dteam add <slot> <hewan|stat> [level=N] [weapon=senjata] [label=teks]
//   dteam set ...               sama dengan add (menimpa slot)
//   dteam clear <slot>          kosongkan slot
//   dteam swap <slot1> <slot2>  tukar posisi pet
const { MessageFlags } = require('discord.js');
const store = require('../utils/battleTeamStorage');
const dexStore = require('../utils/animalDexStorage');
const animalDex = require('../services/animalDex');
const sim = require('../services/battleSim');
const simParser = require('../utils/simParser');
const globalSim = require('../services/globalSim');
const blueprintUtil = require('../utils/blueprint');
const data = require('../data/battleData');
const passiveData = require('../data/passiveData');
const emoji = require('../services/battleEmoji');
const { DEFAULT_LEVEL, MAX_LEVEL } = data;
const {
  teamEmbed, teamListEmbed, errorEmbed, okEmbed, warnEmbed,
  teamButtons, isTeamButton, parseTeamButton,
} = require('../ui/battlePanel');
const teamPanel = require('../ui/teamPanel');
const { commandHelpEmbed } = require('../ui/commandHelp');

function usageSections(prefix = 'd') {
  return [
    {
      name: '🐾 Tim',
      value: [
        `\`${prefix} tm\` — panel tim (pindah lewat ◀ ▶ atau menu pilih)`,
        `\`${prefix} team list\` — daftar tim beserta ID`,
        `\`${prefix} team new <nama>\` — buat tim baru (ID otomatis 1-21)`,
        `\`${prefix} team pick <id|nama>\` — jadikan tim aktif`,
        `\`${prefix} team show [id|nama]\` — lihat isi tim`,
        `\`${prefix} team del <id|nama>\` / \`${prefix} team rename <id|nama> <baru>\``,
      ].join('\n'),
    },
    {
      name: '🧩 Slot & Senjata',
      value: [
        `\`${prefix} team add <slot> <hewan|stat> [opsi]\` — isi slot 1-3`,
        `\`${prefix}tm s <senjata> [quality] [pasif [quality]] [slot]\` — pasang/ganti senjata, mis. \`${prefix}tm s crune 100,100,85 dc 3\``,
        `\`${prefix} team clear <slot>\` — kosongkan slot`,
        `\`${prefix} team swap <slot1> <slot2>\` — tukar posisi pet di tim aktif`,
      ].join('\n'),
    },
    {
      name: '🤖 Optimasi Otomatis',
      value: [
        `\`${prefix} tm auto [tim] [slot=<n>] [lvl<n>|lvl<n>/<m>] [quality=<n>] [runs=<n>] [passives=1-3] vs <komposisi lawan>\``,
        `Mis. \`${prefix} tm auto slot=1 level=60 quality=85 vs 91 adawong aegis frarm frarm\``,
        'Tanpa `slot=`, semua slot terisi dicari. Dengan `slot=1` (boleh `slot=1,2`), hanya slot itu yang dicarikan senjata; slot lain tetap bertarung memakai senjata tersimpan.',
        'Level seperti perintah simulasi: `lvl100` (kedua sisi), `lvl100/60` (kita/lawan), `lvl/40` (lawan saja); `level=` hanya sisi kita dan menang atas `lvl`.',
        '`quality=` quality senjata kandidat (default 100), `runs=` jumlah run finalis (default 60, 10-500).',
        '`passives=` = jumlah pasif maksimal yang dicari (default 3, sesuai batas senjata): 1 hanya pasif tunggal, 2 ikut pasangan, 3 ikut tiga pasif untuk Orb of Potency.',
        'Pencarian dua tahap: saring 8 run untuk semua kombinasi, lalu 8 finalis diuji `runs` kali dengan seed tetap supaya hasil konsisten.',
        `Hasil menampilkan menang/seri/kalah. Seri = pertarungan tidak selesai dalam ${data.limits.maxTurns} turn, jadi tidak dihitung menang.`,
        'Tanpa nama/ID, dipakai tim aktif. Tiap kombinasi dijalankan 10 kali; senjata dianggap Fabled (100). Hasil tidak disimpan, pasang manual dengan `tm s`.',
      ].join('\n'),
    },
    {
      name: '📦 Blueprint',
      value: [
        `\`${prefix} team new <nama> | <blueprint>\` — buat tim langsung dari blueprint`,
        `\`${prefix} team blueprint <nama> | <blueprint>\` — sama, nama perintah eksplisit`,
      ].join('\n'),
    },
    {
      name: '⚙️ Opsi Slot',
      value: [
        'Opsi: `level=50` (default 50), `weapon=gsword`, `quality=80`, `passive=1,12`, `label=tank`',
        'Stat manual: `hp=14,att=6,pr=2,wp=3,mag=0,mr=1` atau `14,6,2,3,0,1`',
      ].join('\n'),
    },
  ];
}

function usage(prefix = 'd') {
  return usageSections(prefix).map(section => `**${section.name}**\n${section.value}`).join('\n\n');
}

// Mencari hewan di dex: nama persis dulu, lalu pencarian longgar.
function findDexAnimal(query) {
  const key = String(query || '').trim().toLowerCase();
  if (!key) return null;
  const exact = dexStore.getAnimal(key);
  if (exact) return exact;
  const found = dexStore.searchAnimals(key);
  return found.length ? found[0] : null;
}

// Argumen `kunci=nilai` yang dikenal pada `dteam add`.
function parseOptions(args) {
  const options = {};
  const rest = [];
  for (const arg of args) {
    const m = /^([a-zA-Z]+)=(.+)$/.exec(arg);
    if (!m) { rest.push(arg); continue; }
    const key = m[1].toLowerCase();
    if (!['level', 'weapon', 'quality', 'passive', 'passives', 'label'].includes(key)) { rest.push(arg); continue; }
    options[key] = m[2];
  }
  return { options, rest };
}

const NUMBER = /^\d+$/;
const NUMBER_LIST = /^\d+(?:\s*,\s*\d+)+$/;

function parseQualityToken(token) {
  const values = String(token).split(',').map(value => Number(value.trim()));
  if (!values.length || values.some(value => !Number.isFinite(value) || value < 0 || value > 100)) {
    return { error: `Quality \`${token}\` harus angka 0-100.` };
  }
  return { quality: values.length === 1 ? values[0] : values };
}

function passiveIdOf(passive) {
  return passive && typeof passive === 'object' ? passive.id : passive;
}

// `dtm s <senjata> [quality] [pasif [quality]] [slot]`
// Contoh: `dtm s crune 100,100,85 dc 3` memasang Rune of Celebration
// quality 100,100,85 + Discharge ke slot 3.
function parseWeaponArgs(args, prefix = 'd') {
  const tokens = args.map(a => String(a).trim()).filter(Boolean);
  if (!tokens.length) return { error: 'Sebutkan senjatanya.' };

  let slot = 1;
  const last = tokens[tokens.length - 1];
  if (NUMBER.test(last)) {
    const n = Number(last);
    if (n < 1 || n > store.MAX_SLOTS) {
      return { error: `Slot harus 1-${store.MAX_SLOTS}.` };
    }
    slot = n;
    tokens.pop();
  }
  if (!tokens.length) return { error: 'Sebutkan senjatanya.' };

  const weaponQuery = tokens.shift();
  const weapon = parseWeapon(weaponQuery);
  if (weapon.error) return { error: weapon.error };

  let weaponQuality = null;
  if (tokens.length && (NUMBER.test(tokens[0]) || NUMBER_LIST.test(tokens[0]))) {
    const parsed = parseQualityToken(tokens.shift());
    if (parsed.error) return { error: parsed.error };
    weaponQuality = parsed.quality;
  }

  const passives = [];
  const warnings = [];
  let pendingCount = 0;
  while (tokens.length) {
    const token = tokens.shift();
    let id;
    // `passive=12` tetap diterima supaya id numerik bisa dipakai langsung.
    const byId = /^passive=(\d+)$/i.exec(token);
    if (byId) {
      id = Number(byId[1]);
    } else {
      const found = passiveData.get(token);
      if (found) {
        id = found.id;
      } else {
        const pendingPassive = passiveData.findPending(token);
        if (pendingPassive) {
          warnings.push(`Pasif **${pendingPassive.name}** belum punya mekanik simulasi; diabaikan.`);
          pendingCount += 1;
          if (tokens.length && (NUMBER.test(tokens[0]) || NUMBER_LIST.test(tokens[0]))) tokens.shift();
          continue;
        }
        return { error: `Pasif \`${token}\` tidak dikenal. Contoh: ${passiveNames()}.` };
      }
    }

    let quality = null;
    if (tokens.length && (NUMBER.test(tokens[0]) || NUMBER_LIST.test(tokens[0]))) {
      const parsed = parseQualityToken(tokens.shift());
      if (parsed.error) return { error: parsed.error };
      quality = parsed.quality;
    }
    passives.push(quality == null ? id : { id, quality });
  }

  const weaponDef = data.weapons().find(w => w.id === weapon.weaponId);
  const countError = validatePassiveCount(weaponDef, Array(passives.length + pendingCount).fill(null), prefix);
  if (countError) return { error: countError };

  return { slot, weaponId: weapon.weaponId, weaponQuality, passives, pendingCount, warnings };
}

// Senjata punya `passiveCount` pasif bawaan dan kini boleh ditambah sampai
// `passiveCount + passiveBonus`. Jadi jumlah pasif yang sah adalah rentang,
// bukan angka pasti: Great Sword 1-2, Orb of Potency 2-3, Rune of the Forgotten
// 0-2 (boleh tanpa pasif sama sekali).
function validatePassiveCount(weapon, passives, prefix = 'd') {
  if (!weapon) return null;
  const duplicateUnique = passives.find((id, index) =>
    passives.indexOf(id) !== index && passiveData.get(id)?.unique);
  if (duplicateUnique) {
    return `**${passiveData.get(duplicateUnique).name}** adalah Unique Passive dan hanya bisa dipasang sekali per senjata.`;
  }
  const { min, max } = data.passiveRange(weapon);
  const given = passives.length;
  if (given >= min && given <= max) return null;

  const slotText = min === max ? `${max} pasif` : `${min}-${max} pasif`;
  const alias = weapon.aliases[0];

  if (given > max) {
    return `**${weapon.name}** hanya bisa memakai ${slotText}, kamu menyebut ${given}.`;
  }
  const example = ['crit', 'th', 'str'].slice(0, min).join(' ');
  return `**${weapon.name}** butuh minimal ${min} pasif (maksimal ${max}), kamu menyebut ${given}. ` +
    `Contoh: \`${prefix}tm s ${alias} ${example}\`.`;
}

// Nama pasif yang punya mekanik, dipakai untuk pesan bantuan.
function passiveNames() {
  return passiveData.all()
    .filter(p => passiveData.hasMechanic(p.id))
    .map(p => p.aliases?.[0] || p.name.toLowerCase())
    .join(', ');
}

function parseWeapon(value) {
  if (!value) return { weaponId: null };
  const weapon = data.findWeapon(value);
  if (weapon) return { weaponId: weapon.id };

  // Nama/alias dikenal tetapi stat dan ability-nya belum ada di data battle.
  const pending = data.findPendingWeapon(value);
  if (pending) {
    return { error: `Senjata **${pending.name}** belum punya data simulasi (stat & ability). Catat dulu, tambahkan di update berikutnya.` };
  }
  const names = data.weapons().map(w => w.aliases[0]).join(', ');
  return { error: `Senjata \`${value}\` tidak dikenal. Contoh: ${names}.` };
}

// Nama tim selalu ditampilkan bersama ID-nya supaya user langsung tahu angka
// yang bisa dipakai di `d sim` atau `d team pick`.
function labelOf(team) {
  if (!team) return '-';
  return team.slotId != null ? `[${team.slotId}] ${team.name}` : team.name;
}

// Pesan singkat ditulis sebagai teks di call site; helper ini mengubahnya jadi
// embed dengan warna sesuai isinya supaya tidak ada balasan teks polos.
function say(send, message, text) {
  const embed = text.startsWith('❌') ? errorEmbed(text)
    : text.startsWith('✅') || text.startsWith('🗑️') ? okEmbed(text)
      : warnEmbed(text);
  return send(message, embed);
}

// Panel memuat emoji hewan, dan emoji itu baru bisa dirender setelah di-mirror
// ke aplikasi bot. `d dex` menunggu mirror sebelum render; panel harus sama,
// kalau tidak render pertama selalu menampilkan ikon netral 🐾.
function animalsOf(team) {
  if (!team) return [];
  return (team.slots || []).map(slot => (slot.animalKey ? dexStore.resolveAnimal(slot.animalKey) : null));
}

// `team new Nama | snail sword crit` atau `team new Nama snail sword crit`.
// Pemisah `|` dipakai kalau nama tim mengandung spasi; tanpa itu hanya token
// pertama yang dianggap nama dan sisanya harus terlihat seperti blueprint.
function splitBlueprintArgs(rest) {
  const raw = rest.join(' ').trim();
  const pipe = raw.indexOf('|');
  if (pipe >= 0) {
    return { name: raw.slice(0, pipe).trim(), blueprint: raw.slice(pipe + 1).trim() };
  }
  if (rest.length > 1) {
    const after = rest.slice(1);
    const first = String(after[0] || '');
    if (simParser.looksInline(after) || simParser.findAnimal(first) || /^\d+$/.test(first)) {
      return { name: rest[0], blueprint: after.join(' ').trim() };
    }
  }
  return { name: raw, blueprint: '' };
}

function createTeamFromBlueprint(message, name, blueprint, prefix, send, userId) {
  const parsed = simParser.parseInlineSide(blueprint, { defaultLevel: DEFAULT_LEVEL, prefix });
  if (parsed.error) return say(send, message, `❌ ${parsed.error}`);
  if (parsed.specs.length > store.MAX_SLOTS) {
    return say(send, message, `❌ Blueprint berisi ${parsed.specs.length} unit; maksimal ${store.MAX_SLOTS} slot per tim.`);
  }

  const result = store.createTeam(userId, name, prefix);
  if (result.error) return say(send, message, `❌ ${result.error}`);
  store.setActiveTeam(userId, result.team.name);

  const slots = blueprintUtil.specsToSlots(parsed.specs);
  for (let index = 0; index < slots.length; index++) {
    const saved = store.setSlot(userId, result.team.name, index + 1, slots[index]);
    if (saved.error) {
      store.deleteTeam(userId, result.team.name);
      return say(send, message, `❌ Gagal mengisi slot ${index + 1}: ${saved.error}`);
    }
  }
  return say(send, message,
    `✅ Tim **[${result.team.slotId}] ${result.team.name}** dibuat dari blueprint dan diaktifkan.\n` +
    `\`\`\`\n${blueprint}\n\`\`\``);
}

const AUTO_SCREEN_RUNS = 8;
const AUTO_FINAL_RUNS = 60;
const AUTO_FINALISTS = 8;
const AUTO_TOP = 3;
// Seed tetap: semua kandidat memakai deret acak yang sama, jadi selisih hasil
// berasal dari senjata/pasif, bukan undian, dan pengulangan perintah konsisten.
const AUTO_SEED = 20261218;
const AUTO_OPTIONS = ['slot', 'level', 'quality', 'runs', 'passives'];
// Sama seperti `d sim`: `lvl100` (kedua sisi), `lvl100/60` (kita/lawan), `lvl/40`
// (lawan saja). `level=` tetap menang atas `lvl` untuk sisi kita.
const AUTO_LEVEL_PATTERN = /^-?lvl(\d*)(?:\/(\d*))?$/;
// Opsi ini milik `team add`/`tm s`; di `tm auto` senjata dan pasif justru dicari.
const AUTO_REJECTED = ['weapon', 'passive', 'label'];

function passiveLabel(id) {
  return passiveData.get?.(id)?.name || `pasif ${id}`;
}

function weaponLabel(id) {
  return data.weapons().find(weapon => weapon.id === Number(id))?.name || null;
}

function loadoutLabel(weaponId, passives) {
  const name = weaponLabel(weaponId) || 'tanpa senjata';
  const list = (passives || []).map(passiveLabel);
  return list.length ? `${name} + ${list.join(' + ')}` : name;
}

const AUTO_PAIR_POOL = 8;
const AUTO_TRIPLE_POOL = 5;

function nChooseK(n, k) {
  if (k > n) return 0;
  let result = 1;
  for (let i = 1; i <= k; i += 1) result = (result * (n - k + i)) / i;
  return Math.round(result);
}

function combinations(list, size) {
  const out = [];
  const walk = (start, current) => {
    if (current.length === size) {
      out.push(current.slice());
      return;
    }
    for (let i = start; i < list.length; i += 1) {
      current.push(list[i]);
      walk(i + 1, current);
      current.pop();
    }
  };
  walk(0, []);
  return out;
}

// Jumlah pasif yang sah per senjata adalah rentang `passiveCount`..`passiveCount +
// passiveBonus`: Orb of Potency 2-3, senjata biasa 1-2, Rune of the Forgotten 0-2.
// Tahap dasar menguji jumlah minimal sampai satu pasif; kombinasi 2-3 pasif diuji
// terpisah memakai pasif yang sudah terbukti bagus.
function basePassiveSets(weapon, allPassives, cap) {
  const { min, max } = data.passiveRange(weapon);
  const sets = [];
  if (min === 0) sets.push([]);
  if (min <= 1 && Math.min(max, cap) >= 1) {
    for (const passive of allPassives) sets.push([passive.id]);
  }
  return sets;
}

function comboPassiveSets(weapon, pool, cap, size) {
  const { min, max } = data.passiveRange(weapon);
  if (min > size || Math.min(max, cap) < size || pool.length < size) return [];
  return combinations(pool, size).map(combo => combo.map(passive => passive.id));
}

function comboCount(weapons, poolSize, cap, size) {
  return weapons.reduce((sum, weapon) => {
    const { min, max } = data.passiveRange(weapon);
    if (min > size || Math.min(max, cap) < size) return sum;
    return sum + nChooseK(poolSize, size);
  }, 0);
}

// Satu kandidat bisa ditolak antrean simulasi kalau user lain baru jalan; ulangi
// sebentar daripada menggagalkan seluruh pencarian.
async function simulateCandidate(specs, opponent, runs) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await globalSim.runGlobalSim(specs, [opponent], { runs, seed: AUTO_SEED });
    } catch (error) {
      if (attempt >= 2 || !/antrean/i.test(error.message)) throw error;
      await new Promise(resolve => setTimeout(resolve, 500));
    }
  }
}

// Bentuk slot untuk `battleSim.toSpecs`. `override` menimpa senjata slot yang
// sedang dicari; `settings` membawa `level=`/`quality=` dari perintah.
function teamSlotSpec(slot, override, settings) {
  return {
    slot: slot.slot,
    level: settings.level || slot.level,
    animalKey: slot.animalKey,
    dexAnimal: slot.animalKey ? dexStore.resolveAnimal(slot.animalKey) : null,
    custom: slot.custom,
    finalStats: slot.finalStats,
    weaponId: override ? override.weaponId : slot.weaponId,
    weaponQuality: override ? settings.quality : slot.weaponQuality,
    passives: override ? override.passives : slot.passives,
  };
}

// `teamSlots` selalu seluruh tim, termasuk saat `slot=` dipakai: pet lain harus
// ikut bertarung supaya hasilnya menggambarkan komposisi nyata, bukan 1 lawan 3.
// Mengembalikan rincian menang/kalah/seri, bukan satu angka: pertarungan yang tidak
// selesai dalam `maxTurns` dihitung seri, dan seri bukan menang. Tanpa rincian ini
// "0% menang" tidak bisa dibedakan antara selalu kalah dan selalu kehabisan turn.
async function winRateOf(teamSlots, overrides, opponent, runs, settings) {
  const built = sim.toSpecs({ slots: teamSlots.map(slot => teamSlotSpec(slot, overrides.get(Number(slot.slot)), settings)) });
  if (built.error) return null;
  const res = await simulateCandidate(built.specs, opponent, runs);
  const tally = res?.tally || { player: 0, enemy: 0, tie: 0 };
  return { win: tally.player / runs, loss: tally.enemy / runs, tie: tally.tie / runs };
}

function percent(value) {
  return `${Math.round((value || 0) * 100)}%`;
}

// `100% menang` kalau bersih; kalau ada seri atau kalah, keduanya ikut ditampilkan.
function rateLabel(stats) {
  if (!stats) return '?';
  const parts = [`${percent(stats.win)} menang`];
  if (stats.tie > 0) parts.push(`${percent(stats.tie)} seri`);
  if (stats.loss > 0) parts.push(`${percent(stats.loss)} kalah`);
  return parts.join(' · ');
}

// `d tm auto [tim] [slot=<n>] [level=<n>] [quality=<n>] [runs=<n>] vs <lawan>`:
// cari senjata + pasif terbaik untuk seluruh slot tim, satu slot pada satu waktu.
// Slot yang sudah selesai dipakai hasil terbaiknya saat mencari slot berikutnya,
// jadi rekomendasinya saling menyesuaikan.
//
// Pencarian dua tahap: semua kombinasi disaring dengan run pendek, lalu beberapa
// finalis diuji ulang dengan run panjang. Tanpa ini, 10 run membuat urutan
// didominasi undian (senjata bagus bisa tampil 0%).
async function autoTeam({ message, rest, prefix, send }) {
  const vsIdx = rest.findIndex(arg => String(arg).toLowerCase() === 'vs');
  if (vsIdx < 0) {
    return say(send, message, [
      `Format: \`${prefix} tm auto [tim] [slot=<n>] [lvl<n>|lvl<n>/<m>] [level=<n>] [quality=<n>] [runs=<n>] [passives=1-3] vs <komposisi lawan>\``,
      `Contoh: \`${prefix} tm auto vs 91 adawong aegis frarm frarm\` (semua slot, tim aktif)`,
      `\`${prefix} tm auto 3 slot=1 level=60 quality=85 vs ...\` (tim ID 3, hanya slot 1)`,
    ].join('\n'));
  }

  const options = new Map();
  const nameParts = [];
  let levelFlag = null;
  for (const arg of rest.slice(0, vsIdx)) {
    const levelMatch = AUTO_LEVEL_PATTERN.exec(arg);
    if (levelMatch) {
      const player = levelMatch[1] ? Number(levelMatch[1]) : null;
      const enemy = levelMatch[2] === undefined ? player : (levelMatch[2] ? Number(levelMatch[2]) : null);
      if (player == null && enemy == null) {
        return say(send, message, `Format level salah. Contoh: \`${prefix} tm auto lvl100 vs ...\`, \`${prefix} tm auto lvl100/60 vs ...\`, \`${prefix} tm auto lvl/40 vs ...\`.`);
      }
      levelFlag = { player, enemy };
      continue;
    }
    const match = /^([a-zA-Z]+)=(.+)$/.exec(arg);
    const key = match ? match[1].toLowerCase() : null;
    if (key && AUTO_OPTIONS.includes(key)) {
      options.set(key, match[2]);
    } else if (key && AUTO_REJECTED.includes(key)) {
      return say(send, message, `Opsi \`${key}=\` tidak dipakai di \`tm auto\` — senjata dan pasif justru yang dicari. Opsi yang bisa dipakai: \`slot=\`, \`level=\`, \`quality=\`, \`runs=\`, \`passives=\`, atau \`lvl100\`.`);
    } else {
      nameParts.push(arg);
    }
  }
  const teamRef = nameParts.join(' ').trim();
  const blueprint = rest.slice(vsIdx + 1).join(' ');
  if (!blueprint) return say(send, message, `Sebutkan lawannya. Contoh: \`${prefix} tm auto vs 91 adawong aegis frarm frarm\``);

  const levelOverride = options.has('level') ? Number(options.get('level')) : (levelFlag ? levelFlag.player : null);
  if (levelOverride !== null && (!Number.isInteger(levelOverride) || levelOverride < 1 || levelOverride > MAX_LEVEL)) {
    return say(send, message, `\`level=\`/\`lvl\` harus angka 1-${MAX_LEVEL}.`);
  }
  const enemyLevel = levelFlag ? levelFlag.enemy : null;
  if (enemyLevel !== null && (!Number.isInteger(enemyLevel) || enemyLevel < 1 || enemyLevel > MAX_LEVEL)) {
    return say(send, message, `Level lawan harus angka 1-${MAX_LEVEL}.`);
  }
  const weaponQuality = options.has('quality') ? Number(options.get('quality')) : 100;
  if (!Number.isFinite(weaponQuality) || weaponQuality < 0 || weaponQuality > 100) {
    return say(send, message, '`quality=` harus angka 0-100.');
  }
  const finalRuns = options.has('runs') ? Number(options.get('runs')) : AUTO_FINAL_RUNS;
  if (!Number.isInteger(finalRuns) || finalRuns < 10 || finalRuns > 500) {
    return say(send, message, '`runs=` harus angka 10-500.');
  }
  const passiveCap = options.has('passives') ? Number(options.get('passives')) : 3;
  if (!Number.isInteger(passiveCap) || passiveCap < 1 || passiveCap > 3) {
    return say(send, message, '`passives=` harus angka 1-3: jumlah pasif maksimal yang dicari (3 = sesuai batas senjata).');
  }

  const userId = message.author.id;
  const team = teamRef ? store.findTeam(userId, teamRef) : store.getActiveTeam(userId);
  if (!team) {
    return say(send, message, teamRef
      ? `Tim **${teamRef}** tidak ditemukan. Cek daftar tim dengan \`${prefix} team list\`.`
      : `Kamu belum punya tim aktif. Pilih dulu: \`${prefix} team pick <id|nama>\`.`);
  }

  const filled = team.slots.filter(slot => slot.animalKey || slot.custom || slot.finalStats);
  if (!filled.length) {
    return say(send, message, `Tim **${team.name}** belum punya hewan di slot mana pun. Isi dulu: \`${prefix} team add 1 <hewan|stat>\`.`);
  }

  const filledIds = filled.map(slot => Number(slot.slot)).sort((a, b) => a - b);
  let wanted = null;
  if (options.has('slot')) {
    wanted = options.get('slot').split(',').map(value => Number(value.trim()));
    const invalid = wanted.find(slot => !Number.isInteger(slot) || slot < 1 || slot > store.MAX_SLOTS);
    if (invalid !== undefined) {
      return say(send, message, `\`slot=\` harus berisi nomor slot 1-${store.MAX_SLOTS}. Slot terisi di **${team.name}**: ${filledIds.join(', ')}.`);
    }
    const kosong = wanted.find(slot => !filledIds.includes(slot));
    if (kosong !== undefined) {
      return say(send, message, `Slot ${kosong} di tim **${team.name}** masih kosong. Slot terisi: ${filledIds.join(', ')}.`);
    }
  }

  const missingDex = filled.find(slot => slot.animalKey && !slot.custom && !slot.finalStats && !dexStore.resolveAnimal(slot.animalKey));
  if (missingDex) {
    return say(send, message, `Hewan \`${missingDex.animalKey}\` (slot ${missingDex.slot}) belum ada di dex, jadi statnya tidak bisa dihitung. Tangkap dulu hewannya atau isi slot dengan stat manual.`);
  }

  const opponentSide = simParser.parseInlineSide(blueprint, { prefix });
  if (opponentSide.error) return say(send, message, `❌ ${opponentSide.error}`);
  const opponent = {
    label: opponentSide.label || 'lawan',
    specs: enemyLevel === null ? opponentSide.specs : opponentSide.specs.map(spec => ({ ...spec, level: enemyLevel })),
  };

  // Semua slot terisi ikut disimulasikan; `targets` hanya menentukan slot mana yang
  // dicarikan senjata baru.
  const teamSlots = filled;
  const targets = wanted
    ? filled.filter(slot => wanted.includes(Number(slot.slot))).sort((a, b) => Number(a.slot) - Number(b.slot))
    : filled;
  const settings = { level: levelOverride, quality: weaponQuality };

  const allPassives = typeof passiveData.all === 'function' ? passiveData.all() : (passiveData.passives || []);
  const weapons = data.weapons();
  const pairPool = Math.min(AUTO_PAIR_POOL, allPassives.length);
  const triplePool = Math.min(AUTO_TRIPLE_POOL, allPassives.length);
  const perSlotCount = weapons.reduce((sum, weapon) => sum + basePassiveSets(weapon, allPassives, passiveCap).length, 0)
    + comboCount(weapons, pairPool, passiveCap, 2)
    + comboCount(weapons, triplePool, passiveCap, 3);
  const total = perSlotCount * targets.length;

  const scope = wanted ? `slot ${wanted.join(', ')}` : `${targets.length} slot`;
  const levelBits = [];
  if (levelOverride) levelBits.push(`level kita ${levelOverride}`);
  if (enemyLevel) levelBits.push(`level lawan ${enemyLevel}`);
  const levelText = levelBits.length ? ` · ${levelBits.join(' · ')}` : '';
  const pairText = passiveCap === 1 ? ' · pasif tunggal' : ` · pasif maks ${passiveCap}`;
  const header = `🤖 **Auto team** · **${team.name}** vs ${opponent.label}\n_${scope} · saring ${AUTO_SCREEN_RUNS} run, finalis ${finalRuns} run · senjata quality ${weaponQuality}${levelText}${pairText}_`;
  const progress = await message.reply({ embeds: [warnEmbed(`${header}\nMulai menghitung ${total} kombinasi…`)] }).catch(() => null);
  const update = async text => {
    if (!progress || typeof progress.edit !== 'function') return undefined;
    return progress.edit({ embeds: [warnEmbed(text)] }).catch(() => undefined);
  };

  const overrides = new Map();
  const perSlot = [];
  let done = 0;
  let lastUpdate = 0;
  try {
    for (const slot of targets) {
      const slotId = Number(slot.slot);
      const before = await winRateOf(teamSlots, overrides, opponent, finalRuns, settings);

      const screened = [];
      const screen = async (weapon, passives) => {
        done += 1;
        const trial = new Map(overrides).set(slotId, { weaponId: weapon.id, passives });
        const rate = await winRateOf(teamSlots, trial, opponent, AUTO_SCREEN_RUNS, settings);
        if (rate != null) screened.push({ weapon, passives, screenRate: rate });
        // Edit dibatasi waktu, bukan per jumlah kandidat: Discord membatasi laju
        // edit pesan, sedangkan ribuan kombinasi selesai dalam hitungan detik.
        if (Date.now() - lastUpdate >= 2000) {
          lastUpdate = Date.now();
          await update(`${header}\nSlot ${slot.slot} · ${Math.round((done / total) * 100)}% (${done}/${total})`);
        }
      };

      for (const weapon of weapons) {
        for (const passives of basePassiveSets(weapon, allPassives, passiveCap)) await screen(weapon, passives);
      }

      // Kombinasi 2-3 pasif hanya diuji dengan pasif yang sudah terbukti bagus
      // sendirian; menguji semua pasangan untuk semua senjata butuh ~10x waktu.
      const passiveRank = new Map();
      for (const row of screened) {
        if (row.passives.length !== 1) continue;
        const id = row.passives[0];
        passiveRank.set(id, Math.max(passiveRank.get(id) ?? 0, row.screenRate.win));
      }
      const ranked = [...passiveRank.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([id]) => allPassives.find(passive => passive.id === id))
        .filter(Boolean);
      const pairPoolPassives = (ranked.length ? ranked : allPassives).slice(0, pairPool);
      const triplePoolPassives = (ranked.length ? ranked : allPassives).slice(0, triplePool);

      for (const weapon of weapons) {
        for (const passives of comboPassiveSets(weapon, pairPoolPassives, passiveCap, 2)) await screen(weapon, passives);
        for (const passives of comboPassiveSets(weapon, triplePoolPassives, passiveCap, 3)) await screen(weapon, passives);
      }

      // Saat win rate sama, kombinasi dengan pasif lebih banyak diutamakan: kalau
      // hasilnya seri, tambahan pasif hanya menambah stat, bukan mengurangi.
      screened.sort((a, b) => b.screenRate.win - a.screenRate.win || b.passives.length - a.passives.length);
      // Finalis dibatasi maksimal dua kombinasi per senjata supaya daftar tidak
      // dihabiskan variasi pasif dari satu senjata saja.
      const finalists = [];
      const perWeapon = new Map();
      for (const row of screened) {
        const used = perWeapon.get(row.weapon.id) || 0;
        if (used >= 2) continue;
        perWeapon.set(row.weapon.id, used + 1);
        finalists.push(row);
        if (finalists.length >= AUTO_FINALISTS) break;
      }

      const results = [];
      for (const candidate of finalists) {
        const trial = new Map(overrides).set(slotId, { weaponId: candidate.weapon.id, passives: candidate.passives });
        const stats = await winRateOf(teamSlots, trial, opponent, finalRuns, settings);
        results.push({ ...candidate, stats: stats || { win: 0, loss: 0, tie: 1 } });
      }
      results.sort((a, b) => b.stats.win - a.stats.win || b.passives.length - a.passives.length);
      if (results.length) {
        overrides.set(slotId, { weaponId: results[0].weapon.id, passives: results[0].passives });
      }
      // Satu baris per senjata: variasi pasif pada senjata yang sama tidak perlu
      // memenuhi daftar, yang penting senjata mana dan pasif terbaiknya.
      const bestPerWeapon = [];
      const seen = new Set();
      for (const row of results) {
        if (seen.has(row.weapon.id)) continue;
        seen.add(row.weapon.id);
        bestPerWeapon.push(row);
      }
      perSlot.push({
        slot,
        results: bestPerWeapon.slice(0, AUTO_TOP),
        before: before == null ? null : before,
        current: loadoutLabel(slot.weaponId, slot.passives),
      });
    }
  } catch (error) {
    return update(`${header}\n❌ ${error.message}`);
  }

  const teamBefore = await winRateOf(teamSlots, new Map(), opponent, finalRuns, settings);
  const teamAfter = await winRateOf(teamSlots, overrides, opponent, finalRuns, settings);

  const blocks = perSlot.filter(entry => entry.results.length).map(entry => {
    const lines = entry.results.map((row, index) => {
      const passiveText = row.passives.length ? ` + ${row.passives.map(passiveLabel).join(' + ')}` : ' tanpa pasif';
      return `${index + 1}. **${row.weapon.name}**${passiveText} — ${rateLabel(row.stats)}`;
    });
    const level = levelOverride || entry.slot.level || 1;
    const beforeText = entry.before == null ? '' : `Sekarang: ${entry.current} — ${rateLabel(entry.before)}\n`;
    return `**Slot ${entry.slot.slot} · ${entry.slot.animalKey || 'stat manual'} (Lv ${level})**\n${beforeText}${lines.join('\n')}\n\`${prefix} tm s <senjata> <pasif> ${entry.slot.slot}\``;
  });

  if (!blocks.length) {
    return update(`${header}\n❌ Tidak ada kombinasi yang bisa disimulasikan. Cek hewan di dex atau stat slot.`);
  }

  const winOf = stats => (stats ? percent(stats.win) : '?');
  const footer = `Tim: ${winOf(teamBefore)} → ${winOf(teamAfter)} menang (${finalRuns} run, seed tetap)`;
  const bestStats = perSlot.reduce((best, entry) => {
    const top = entry.results[0]?.stats;
    return top && (!best || top.win > best.win) ? top : best;
  }, null);
  const maxTurns = data.limits?.maxTurns;
  const warning = !bestStats
    ? ''
    : bestStats.win === 0 && bestStats.tie > 0
      ? `\n⚠️ Tidak ada kombinasi yang menang: pertarungan tidak selesai dalam ${maxTurns} turn (seri). Tambah damage atau turunkan HP lawan.`
      : bestStats.win === 0
        ? '\n⚠️ Semua kombinasi tetap kalah. Cek level/stat tim atau ganti lawan — senjata saja tidak cukup.'
        : '';
  const finalNote = teamSlots.some(slot => slot.finalStats)
    ? '\n_Slot dengan stat final (import kartu) tidak berubah walau senjatanya diganti._'
    : '';
  return update(`${header}\n\n${blocks.join('\n\n')}\n\n${footer}${warning}${finalNote}`);
}

async function handleTeamCommand(message, args, prefix, deps = {}) {
  // Semua balasan memakai embed, konsisten dengan panel dan game lain.
  const send = deps.sendEmbed || ((m, embed) => m.reply({ embeds: [embed] }));

  const userId = message.author.id;
  const sub = (args[0] || '').toLowerCase();
  const rest = args.slice(1);

  if (sub === 'auto') return autoTeam({ message, rest, prefix, send });

  if (sub === 'help' || sub === 'bantuan') {
    return send(message, commandHelpEmbed({ title: '🐾 Tim Kustom', sections: usageSections(prefix) }));
  }

  // Tanpa argumen `dtm` langsung menampilkan panel komposisi tim, bukan daftar
  // nama. Pindah tim lewat tombol panah atau select menu.
  if (!sub || sub === 'panel') {
    return sendTeamPanel(message, prefix, userId, deps);
  }

  if (sub === 'list') {
    const teams = store.listTeams(userId);
    const active = store.getActiveTeam(userId);
    await animalDex.ensureAnimalEmojis(teams.flatMap(animalsOf));
    const payload = {
      embeds: [teamListEmbed(teams, active, prefix)],
      components: teamButtons(teams, active, userId),
    };
    if (deps.sendPayload) return deps.sendPayload(message, payload);
    return send(message, payload.embeds[0]);
  }

  if (sub === 'new' || sub === 'buat') {
    const { name, blueprint } = splitBlueprintArgs(rest);
    if (!name) return say(send, message, `Format: \`${prefix} team new <nama>\` atau \`${prefix} team new <nama> | <blueprint>\``);
    if (!blueprint) {
      const result = store.createTeam(userId, name, prefix);
      if (result.error) return say(send, message, `❌ ${result.error}`);
      // Tim baru langsung aktif: balasan di bawah menyuruh `team add`, dan tanpa
      // ini perintah itu justru menulis ke tim aktif yang lama.
      store.setActiveTeam(userId, result.team.name);
      return say(send, message, `✅ Tim **[${result.team.slotId}] ${result.team.name}** dibuat dan diaktifkan. Isi slot dengan \`${prefix} team add 1 <hewan>\`.`);
    }
    return createTeamFromBlueprint(message, name, blueprint, prefix, send, userId);
  }

  if (sub === 'blueprint' || sub === 'bp') {
    const { name, blueprint } = splitBlueprintArgs(rest);
    if (!name || !blueprint) {
      return say(send, message, `Format: \`${prefix} team blueprint <nama> | <blueprint>\``);
    }
    return createTeamFromBlueprint(message, name, blueprint, prefix, send, userId);
  }

  if (sub === 'pick' || sub === 'pilih' || sub === 'use') {
    const name = rest.join(' ');
    if (!name) return say(send, message, `Format: \`${prefix} team pick <nama>\``);
    const result = store.setActiveTeam(userId, name);
    if (result.error) return say(send, message, `❌ ${result.error}`);
    return say(send, message, `✅ Tim aktif: **${labelOf(result.team)}**.`);
  }

  if (sub === 'show' || sub === 'lihat') {
    const name = rest.join(' ');
    const team = name ? store.findTeam(userId, name) : store.getActiveTeam(userId);
    if (team) await animalDex.ensureAnimalEmojis(animalsOf(team));
    if (!team) return say(send, message, name ? `❌ Tim **${name}** tidak ditemukan.` : `Belum ada tim aktif. Buat dengan \`${prefix} team new <nama>\`.`);
    const active = store.getActiveTeam(userId);
    return send(message, teamEmbed(team, { prefix, active: !!active && active.id === team.id, slotId: team.slotId }));
  }

  if (sub === 'del' || sub === 'hapus' || sub === 'delete') {
    const name = rest.join(' ');
    if (!name) return say(send, message, `Format: \`${prefix} team del <id|nama>\``);
    const result = store.deleteTeam(userId, name);
    if (result.error) return say(send, message, `❌ ${result.error}`);
    return say(send, message, `🗑️ Tim **${labelOf(result.team)}** dihapus. Slot ID ${result.team.slotId ?? '-'} sekarang bebas.`);
  }

  if (sub === 'rename' || sub === 'ganti') {
    const [from, ...toParts] = rest;
    const to = toParts.join(' ');
    if (!from || !to) return say(send, message, `Format: \`${prefix} team rename <id|nama lama> <nama baru>\``);
    const result = store.renameTeam(userId, from, to);
    if (result.error) return say(send, message, `❌ ${result.error}`);
    return say(send, message, `✅ Tim **${labelOf(result.team)}** sekarang bernama **${result.team.name}**.`);
  }

  if (sub === 'swap' || sub === 'tukar' || sub === 'pindah') {
    const team = store.getActiveTeam(userId);
    if (!team) return say(send, message, `Belum ada tim aktif. Buat dengan \`${prefix} team new <nama>\`.`);
    // Terima `1 2`, `1 ke 2`, `1->2`, dan bentuk lain yang memuat dua angka.
    const numbers = rest.join(' ').match(/\d+/g)?.map(Number) || [];
    if (numbers.length !== 2) {
      return say(send, message, `Format: \`${prefix} team swap <slot1> <slot2>\`. Contoh: \`${prefix} team swap 1 2\`.`);
    }
    const [from, to] = numbers;
    if (from < 1 || from > store.MAX_SLOTS || to < 1 || to > store.MAX_SLOTS) {
      return say(send, message, `Slot harus 1-${store.MAX_SLOTS}.`);
    }
    const result = store.swapSlots(userId, team.name, from, to);
    if (result.error) return say(send, message, `❌ ${result.error}`);
    if (result.moved) {
      return say(send, message, `✅ Pet dari slot ${from} dipindahkan ke slot ${to} pada tim **${team.name}**.`);
    }
    return say(send, message, `✅ Posisi pet ditukar: slot ${from} ↔ slot ${to} pada tim **${team.name}**.`);
  }

  if (sub === 'clear' || sub === 'kosongkan') {
    const teamName = store.getActiveTeam(userId);
    if (!teamName) return say(send, message, `Belum ada tim aktif. Buat dengan \`${prefix} team new <nama>\`.`);
    const result = store.clearSlot(userId, teamName.name, rest[0]);
    if (result.error) return say(send, message, `❌ ${result.error}`);
    return say(send, message, `✅ Slot ${rest[0]} dikosongkan dari tim **${teamName.name}**.`);
  }

  if (sub === 's' || sub === 'senjata' || sub === 'weapon') {
    return handleWeaponCommand(message, rest, prefix, send, userId);
  }

  if (sub === 'add' || sub === 'set' || sub === 'isi') {
    return handleAdd(message, rest, prefix, send, userId);
  }

  return send(message, commandHelpEmbed({
    title: '🐾 Tim Kustom',
    description: 'Perintah tidak dikenal.',
    sections: usageSections(prefix),
  }));
}

function handleAdd(message, rest, prefix, send, userId) {
  const team = store.getActiveTeam(userId);
  if (!team) return say(send, message, `Belum ada tim aktif. Buat dengan \`${prefix} team new <nama>\` lalu \`${prefix} team pick <nama>\`.`);

  const slot = Number(rest[0]);
  if (!Number.isInteger(slot) || slot < 1 || slot > store.MAX_SLOTS) {
    return say(send, message, `Slot harus 1-${store.MAX_SLOTS}. Contoh: \`${prefix} team add 1 snail level=50\``);
  }

  const { options, rest: body } = parseOptions(rest.slice(1));
  if (!body.length) return say(send, message, `Sebutkan hewan dex atau stat manual. Contoh: \`${prefix} team add ${slot} snail level=50 weapon=gsword\``);

  const level = options.level ? Number(options.level) : DEFAULT_LEVEL;
  if (options.level && (!Number.isFinite(level) || level < 1 || level > MAX_LEVEL)) {
    return say(send, message, 'Level harus 1-1000.');
  }

  const quality = options.quality ? Number(options.quality) : undefined;
  if (options.quality && (!Number.isFinite(quality) || quality < 0 || quality > 100)) {
    return say(send, message, 'Quality harus 0-100.');
  }

  const weapon = parseWeapon(options.weapon);
  if (weapon.error) return say(send, message, `❌ ${weapon.error}`);

  const passives = (options.passive || options.passives)
    ? (options.passive || options.passives).split(',').map(v => Number(v.trim())).filter(Number.isInteger)
    : undefined;

  if (weapon.weaponId) {
    const weaponDef = data.weapons().find(w => w.id === weapon.weaponId);
    const countError = validatePassiveCount(weaponDef, passives || [], prefix);
    if (countError) return say(send, message, `❌ ${countError}`);
  }

  // Mengganti pet di slot yang sudah punya senjata tidak boleh menghapus
  // senjatanya. Senjata hanya diganti kalau user menyebut `weapon=`.
  const previous = team.slots.find(s => s.slot === slot);
  const keepWeapon = !weapon.weaponId && previous?.weaponId;
  const payload = {
    level,
    label: options.label || null,
    weaponId: weapon.weaponId ?? (keepWeapon ? previous.weaponId : null),
    weaponQuality: quality ?? (keepWeapon ? previous.weaponQuality : null),
    passives: passives ?? (keepWeapon ? previous.passives : null),
  };

  // Format stat manual: mengandung '=' atau tepat 6 angka.
  const raw = body.join(' ');
  const looksLikeStats = raw.includes('=') || /^[\d\s,-]+$/.test(raw);
  if (looksLikeStats) {
    const parsed = sim.parseCustomStats(raw);
    if (parsed.error) return say(send, message, `❌ ${parsed.error}`);
    const result = store.setSlot(userId, team.name, slot, { ...payload, custom: parsed.custom });
    if (result.error) return say(send, message, `❌ ${result.error}`);
    const stats = sim.STAT_KEYS.map(k => `${sim.STAT_LABELS[k]} ${parsed.custom[k]}`).join(' · ');
    return say(send, message, `✅ Slot ${slot} tim **${team.name}** diisi stat manual: ${stats} (level ${level}).`);
  }

  const animal = findDexAnimal(raw);
  if (!animal) {
    return say(send, message, `❌ Hewan \`${raw}\` belum ada di dex. Tangkap dulu lewat Lucy, atau isi stat manual:\n` +
      `\`${prefix} team add ${slot} hp=14,att=6,pr=2,wp=3,mag=0,mr=1 level=50\``);
  }
  const coeffs = sim.dexStatsToCustom(animal);
  if (!coeffs) {
    return say(send, message, `❌ Data stat \`${animal.name}\` di dex tidak lengkap. Isi stat manual saja.`);
  }
  const result = store.setSlot(userId, team.name, slot, { ...payload, animalKey: animal.nameKey });
  if (result.error) return say(send, message, `❌ ${result.error}`);
  return say(send, message, `✅ Slot ${slot} tim **${team.name}**: **${animal.name}** level ${level}` +
    (weapon.weaponId ? ` + ${data.weapons().find(w => w.id === weapon.weaponId).name}` : '') + '.');
}

// `dtm s <senjata> [quality] [pasif [quality]] [slot]`
function handleWeaponCommand(message, rest, prefix, send, userId) {
  const team = store.getActiveTeam(userId);
  if (!team) {
    return say(send, message, `Belum ada tim aktif. Buat dengan \`${prefix} team new <nama>\` lalu \`${prefix} team pick <nama>\`.`);
  }

  const parsed = parseWeaponArgs(rest, prefix);
  if (parsed.error) {
    return say(send, message, `❌ ${parsed.error}`);
  }

  const weapon = data.weapons().find(w => w.id === parsed.weaponId);
  // Pasif yang belum punya mekanik (mis. Conservation/Conserve) tetap boleh
  // dipasang, tetapi diabaikan di simulasi supaya senjata tidak gagal dipasang.
  const supported = parsed.passives.filter(passive => passiveData.hasMechanic(passiveIdOf(passive)));
  const unsupported = parsed.passives.filter(passive => !passiveData.hasMechanic(passiveIdOf(passive)));
  const warnings = [...(parsed.warnings || [])];
  if (unsupported.length) {
    const names = unsupported.map(passive => passiveData.get(passiveIdOf(passive))?.name || `#${passiveIdOf(passive)}`).join(', ');
    warnings.push(`Pasif ${names} belum punya mekanik simulasi; diabaikan.`);
  }

  // Quality slot dipertahankan saat mengganti senjata, supaya tier yang sudah
  // diatur lewat `d team add ... quality=` tidak hilang tanpa disadari.
  const previous = team.slots.find(x => x.slot === parsed.slot);
  const result = store.setWeapon(userId, team.name, parsed.slot, {
    weaponId: parsed.weaponId,
    weaponQuality: parsed.weaponQuality ?? previous?.weaponQuality ?? null,
    passives: supported.length ? supported : null,
  });
  if (result.error) return say(send, message, `❌ ${result.error}`);

  const slot = result.team.slots.find(x => x.slot === parsed.slot);
  const quality = slot.weaponQuality ?? data.DEFAULT_QUALITY;
  const rankQuality = Array.isArray(quality)
    ? Math.round(quality.reduce((sum, value) => sum + Number(value || 0), 0) / quality.length)
    : quality;
  const icon = emoji.weaponEmoji(parsed.weaponId, rankQuality);
  const rank = emoji.rankEmoji(rankQuality);
  const passiveText = supported.length
    ? supported.map(passive => {
      const id = passiveIdOf(passive);
      const passiveQuality = passive && typeof passive === 'object' && passive.quality != null
        ? passive.quality
        : rankQuality;
      return `${emoji.passiveEmoji(id, passiveQuality)} ${passiveData.get(id).name}`;
    }).join(', ')
    : 'tanpa pasif (senjata ini memang tidak punya pasif)';

  const warningText = warnings.length ? `\n⚠️ ${warnings.join(' ')}` : '';
  return say(send, message, `✅ Slot ${parsed.slot} tim **${team.name}**: ${rank}${icon} **${weapon.name}**\n` +
    `Pasif: ${passiveText}${warningText}`);
}

// Klik tombol pemilih tim. Hanya pemilik panel yang boleh memakainya.

// Panel `dtm`: satu pesan berisi komposisi tim. Emoji hewan perlu disiapkan
// dulu supaya render pertama tidak jatuh ke ikon netral.
async function sendTeamPanel(message, prefix, userId, deps = {}) {
  const teams = store.listTeams(userId);
  const active = store.getActiveTeam(userId);
  await animalDex.ensureAnimalEmojis(teams.flatMap(animalsOf));
  const payload = teamPanel.panelPayload(teams, teamPanel.indexOfActive(teams, active), userId, { prefix, active });
  delete payload.team;
  delete payload.index;
  delete payload.total;
  if (deps.sendPayload) return deps.sendPayload(message, payload);
  const send = deps.sendEmbed || ((m, embed) => m.reply({ embeds: [embed] }));
  return send(message, payload.embeds[0]);
}

// Navigasi panel: panah menggeser indeks, select menu melompat ke tim pilihan,
// lalu tim itu dijadikan aktif dan panel digambar ulang di tempat.
async function handleTeamPanelNav(i, deps = {}) {
  const prefix = deps.prefix || 'd';
  const parsed = teamPanel.parsePanelNav(i.customId);
  const expired = { embeds: [errorEmbed(`Panel kedaluwarsa. Jalankan \`${prefix} tm\` lagi.`)], flags: MessageFlags.Ephemeral };
  if (!parsed.ok) return i.reply(expired);
  // Semua komponen panel tim milik pembuatnya, termasuk select menu. Select
  // menu sempat dikecualikan, padahal menekannya tetap mengubah data pemilik
  // (tim aktif) dan menggambar ulang panel di pesan orang lain.
  if (parsed.userId !== i.user.id) {
    return i.reply({ embeds: [errorEmbed(`Panel ini milik orang lain. Jalankan \`${prefix} tm\` untuk panel kamu.`)], flags: MessageFlags.Ephemeral });
  }

  const teams = store.listTeams(i.user.id);
  if (!teams.length) return i.reply({ embeds: [errorEmbed(`Belum ada tim. Buat dengan \`${prefix} team new <nama>\`.`)], flags: MessageFlags.Ephemeral });

  // Tombol hapus: tekan pertama meminta konfirmasi, `yes` menghapus tim yang
  // sedang ditampilkan, `no` hanya menutup konfirmasi.
  if (parsed.kind === 'delete') {
    return handleDeleteNav(i, parsed, prefix);
  }

  // Select menu hanya berpindah tampilan, sama seperti panah. Tim baru
  // diaktifkan oleh tombol "Pilih Tim Ini".
  const isSelect = Boolean(i.isStringSelectMenu?.());
  let index = parsed.index;
  if (parsed.kind === 'pick') {
    const value = isSelect ? Number(i.values?.[0]) : index;
    index = Number.isInteger(value) && value >= 0 ? value : teamPanel.indexOfActive(teams, store.getActiveTeam(i.user.id));
  }

  const ordered = teamPanel.orderedTeams(teams);
  const target = ordered[Math.max(0, Math.min(index, ordered.length - 1))];
  if (!target) return i.reply(expired);

  // Ekspor hanya membaca tim yang sedang ditampilkan; tidak mengubah tim aktif.
  if (parsed.kind === 'export') {
    return i.reply({ embeds: [teamPanel.blueprintEmbed(target, { prefix })], flags: MessageFlags.Ephemeral });
  }

  // Panah dan select menu hanya berpindah tampilan. Tim diaktifkan lewat
  // tombol "Pilih Tim Ini".
  if (parsed.kind === 'pick' && !isSelect) {
    store.setActiveTeam(i.user.id, String(target.slotId ?? target.name));
  }
  await animalDex.ensureAnimalEmojis(teams.flatMap(animalsOf));
  const fresh = store.listTeams(i.user.id);
  const active = store.getActiveTeam(i.user.id);
  // Panah dan select menu mempertahankan tim yang sedang dilihat; tombol
  // pilih mengikuti tim aktif yang baru.
  const panelIndex = parsed.kind === 'pick' && !isSelect
    ? teamPanel.indexOfActive(fresh, active)
    : Math.max(0, Math.min(index, fresh.length - 1));
  const payload = teamPanel.panelPayload(fresh, panelIndex, i.user.id, { prefix, active });
  delete payload.team;
  delete payload.index;
  delete payload.total;
  return i.update(payload).catch(async () => {
    await i.reply({ embeds: [errorEmbed(`Panel tidak bisa diperbarui. Jalankan \`${prefix} tm\` lagi.`)], flags: MessageFlags.Ephemeral });
  });
}

// `🗑️` di panel tim. Konfirmasi dua langkah supaya satu salah tekan tidak
// membuang tim beserta senjata dan levelnya.
async function handleDeleteNav(i, parsed, prefix = 'd') {
  const teams = teamPanel.orderedTeams(store.listTeams(i.user.id));
  const target = teams[parsed.index];
  if (!target) {
    return i.reply({ embeds: [errorEmbed(`Tim tidak ditemukan. Jalankan \`${prefix} tm\` lagi.`)], flags: MessageFlags.Ephemeral });
  }

  if (parsed.confirm === 'no') {
    return i.update({ components: [] }).catch(() => i.reply({
      embeds: [okEmbed('Dibatalkan. Tim tidak dihapus.')], flags: MessageFlags.Ephemeral,
    }));
  }

  if (parsed.confirm !== 'yes') {
    return i.reply({
      embeds: [warnEmbed(`Hapus tim **${labelOf(target)}**? Tindakan ini tidak bisa dibatalkan.`)],
      components: teamPanel.deleteConfirmComponents(i.user.id, parsed.index, target.name),
      flags: MessageFlags.Ephemeral,
    });
  }

  const result = store.deleteTeam(i.user.id, String(target.slotId ?? target.name));
  if (result.error) {
    return i.update({ embeds: [errorEmbed(result.error)], components: [] }).catch(() => null);
  }
  // Panel diperbarui di tempat: tim aktif boleh hilang, jadi pakai tim pertama
  // yang tersisa (kalau ada) agar panel tidak kosong tanpa isi.
  const fresh = store.listTeams(i.user.id);
  const active = store.getActiveTeam(i.user.id);
  await animalDex.ensureAnimalEmojis(fresh.flatMap(animalsOf));
  const payload = teamPanel.panelPayload(fresh, teamPanel.indexOfActive(fresh, active), i.user.id, { prefix, active });
  delete payload.team;
  delete payload.index;
  delete payload.total;
  payload.embeds.push(errorEmbed(`🗑️ Tim **${labelOf(result.team)}** dihapus.`));
  return i.update(payload).catch(() => i.reply({
    embeds: [okEmbed(`🗑️ Tim **${labelOf(result.team)}** dihapus.`)], flags: MessageFlags.Ephemeral,
  }));
}

async function handleTeamButton(i, deps = {}) {
  const prefix = deps.prefix || 'd';
  const parsed = parseTeamButton(i.customId);
  if (!parsed.ok) return i.reply({ content: `Tombol kedaluwarsa. Jalankan \`${prefix} team list\` lagi.`, flags: 64 });
  const ephemeral = { embeds: [errorEmbed(`Tombol ini milik orang lain. Jalankan \`${prefix} team list\` untuk daftar tim kamu.`)], flags: MessageFlags.Ephemeral };
  if (parsed.userId !== i.user.id) return i.reply(ephemeral);

  const teams = store.listTeams(i.user.id);
  const team = teams[parsed.index];
  if (!team) {
    return i.reply({ embeds: [errorEmbed(`Tim tidak ditemukan. Jalankan \`${prefix} team list\` lagi.`)], flags: MessageFlags.Ephemeral });
  }

  store.setActiveTeam(i.user.id, team.name);
  const active = store.getActiveTeam(i.user.id);
  // Panel yang diperbarui juga memuat emoji hewan; siapkan sebelum render.
  await animalDex.ensureAnimalEmojis(teams.flatMap(animalsOf));
  const confirmed = { embeds: [okEmbed(`✅ Tim aktif: **${team.name}**`)], flags: MessageFlags.Ephemeral };

  return i.update({
    embeds: [teamListEmbed(teams, active, prefix)],
    components: teamButtons(teams, active, i.user.id),
  }).then(() => i.followUp(confirmed))
    .catch(() => i.reply(confirmed));
}

module.exports = {
  handleTeamCommand, handleTeamButton, handleTeamPanelNav, sendTeamPanel,
  findDexAnimal, parseOptions, parseWeapon, usage, usageSections, isTeamButton,
};
