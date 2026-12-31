// Kalkulator HuntBot Lucy. Angka dibaca dari pesan Components V2 (`type: 10`)
// atau embed biasa, bukan dari screenshot.
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags } = require('discord.js');
const battleEmoji = require('./battleEmoji');
const animalRanks = require('../data/animalRanks.json');
const animalDexStorage = require('../utils/animalDexStorage');
const animalDex = require('./animalDex');
const petRanks = require('../utils/petRanks');
const { getGuildSettings, DEFAULT_PREFIX } = require('../utils/storage');

const REACTION = '📊';
const LUCY_BOT_ID = process.env.LUCY_BOT_ID || '1438615298012872817';

const TRAITS = [
  { key: 'efficiency', label: 'Efficiency', inc: 10, pow: 1.748, max: 215, base: 25, upg: 1 },
  { key: 'duration', label: 'Duration', inc: 10, pow: 1.7, max: 235, base: 0.5, upg: 0.1 },
  { key: 'cost', label: 'Cost', inc: 1000, pow: 3.4, max: 5, base: 10, upg: -1 },
  { key: 'gain', label: 'Gain', inc: 10, pow: 1.8, max: 200, base: 0, upg: 25 },
  { key: 'exp', label: 'Experience', inc: 10, pow: 1.8, max: 200, base: 0, upg: 35 },
  { key: 'radar', label: 'Radar', inc: 50, pow: 2.5, max: 999, base: 0, upg: 0.00000004 },
];

const TRAIT_BY_KEY = new Map(TRAITS.map(trait => [trait.key, trait]));
const TRAIT_ALIASES = {
  efficiency: 'efficiency', eff: 'efficiency',
  duration: 'duration', dur: 'duration',
  cost: 'cost', lucent: 'cost',
  gain: 'gain',
  exp: 'exp', experience: 'exp', xp: 'exp',
  radar: 'radar',
};

function emojiNames(value) {
  return [...String(value).matchAll(/<a?:(\w+):\d+>/g)].map(match => match[1].toLowerCase());
}

// Trait dikenali dari nama emoji (`efficiency`, `lucent`, `experience`, ...) atau
// label teks di barisnya. Kartu lama memakai label tema bebas, jadi urutan
// posisi tetap dipakai sebagai cadangan.
function traitIndexOf(line) {
  const byKey = key => TRAITS.findIndex(trait => trait.key === key);
  for (const name of emojiNames(line)) {
    const key = TRAIT_ALIASES[name];
    if (key) return byKey(key);
  }
  const label = String(line).match(/\b(efficiency|duration|cost|gain|experience|radar)\b/i)?.[1];
  return label ? byKey(TRAIT_ALIASES[label.toLowerCase()]) : -1;
}

// Satu blok trait jadi `{ level, currentXp, levelXpMax, maxed }`.
function traitProgress(rawLevel, rawProgress) {
  const maxed = String(rawProgress).toUpperCase() === 'MAX';
  const pair = maxed ? null : String(rawProgress).match(/^([\d,.]+)\s*\/\s*([\d,.]+)$/);
  return {
    level: Math.max(0, numberFrom(rawLevel) || 0),
    currentXp: pair ? (numberFrom(pair[1]) || 0) : 0,
    levelXpMax: pair ? (numberFrom(pair[2]) || 0) : null,
    maxed,
  };
}

function parseTraits(text) {
  const lines = String(text).split('\n');
  const byIndex = new Array(TRAITS.length).fill(null);
  const legacy = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const legacyMatch = line.match(/Lvl\s+([\d,]+)\s*\[(MAX|([\d,]+)\s*\/\s*([\d,]+))\]/i);
    if (legacyMatch) {
      legacy.push(traitProgress(legacyMatch[1], legacyMatch[2].toUpperCase() === 'MAX'
        ? 'MAX' : `${legacyMatch[3]}/${legacyMatch[4]}`));
      continue;
    }
    // Format revamp: level di baris trait (`· Lv. 215`), progress di baris
    // berikutnya (`` `[■■■□□]` `3017/36706` `` atau `` `MAX` ``).
    const levelMatch = line.match(/\bLv\.?\s*([\d,]+)/i);
    if (!levelMatch) continue;
    const progressLine = /`(?:MAX|[\d,.]+\s*\/\s*[\d,.]+)`/i.test(line)
      ? line
      : (lines[i + 1] && !/\bLv\.?\s*[\d,]/i.test(lines[i + 1]) ? lines[i + 1] : '');
    const progress = progressLine.match(/`(MAX|[\d,.]+\s*\/\s*[\d,.]+)`/i);
    if (!progress) continue;
    const index = traitIndexOf(line);
    if (index < 0 || byIndex[index]) continue;
    byIndex[index] = traitProgress(levelMatch[1], progress[1].replace(/\s/g, ''));
  }
  if (byIndex.every(Boolean)) return byIndex;
  if (legacy.length >= TRAITS.length) return legacy.slice(0, TRAITS.length);
  return null;
}

const cumulativeCache = new Map();

function cumulativeXp(level, trait) {
  const lvl = Math.max(0, Math.trunc(Number(level) || 0));
  const inc = Number(trait?.inc) || 0;
  const exponent = Number(trait?.pow) || 0;
  const key = inc + ':' + exponent + ':' + lvl;
  if (cumulativeCache.has(key)) return cumulativeCache.get(key);
  let sum = 0;
  for (let i = 1; i <= lvl; i++) sum += Math.trunc(inc * Math.pow(i, exponent));
  cumulativeCache.set(key, sum);
  return sum;
}

function traitTotal(trait) {
  return cumulativeXp(trait.max, trait);
}

const MAX_ALL = TRAITS.reduce((sum, trait) => sum + traitTotal(trait), 0);

// Simulasi huntbot: hasil mengikuti model Lucy (hunts = duration x efficiency,
// hewan = hunts x Max Autohunt, rate rank dari referensi Lucy).
const SIM_RANKS = [
  { key: 'common', rate: 3415 / 5760, threshold: 0 },
  { key: 'uncommon', rate: 1697 / 5760, threshold: 25 },
  { key: 'rare', rate: 580 / 5760, threshold: 50 },
  { key: 'epic', rate: 59 / 5760, threshold: 75 },
  { key: 'mythic', rate: 6 / 5760, threshold: 90 },
  { key: 'legendary', rate: 2 / 5760, threshold: 95 },
  { key: 'fabled', rate: 1 / 100000, threshold: 100 },
  { key: 'patreon', rate: 0.005 },
  { key: 'special', rate: 0.0005 },
  { key: 'hidden', rate: 0.000001 },
  { key: 'bot', rate: 0 },
];
const CPATREON_RATE = 0.0001; // 0,01% drop cpatreon pet
const CPATREON_EMOJI = '<a:cpatreon:1579708081334653002>';
const RANK_PREFIX = { common: 'c', uncommon: 'u', rare: 'r', epic: 'e', mythic: 'm', legendary: 'l', fabled: 'f' };
const sessions = new Map();

function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}
function pruneSessions() {
  const cutoff = Date.now() - 60 * 60 * 1000;
  for (const [id, session] of sessions) if ((session.at || 0) < cutoff) sessions.delete(id);
}
function simulate(parsed, { cpatreon = false, random = false } = {}) {
  const levels = Object.fromEntries((parsed?.traits || []).map(trait => [trait.key, Number(trait.level) || 0]));
  const efficiency = 25 + 1 * (levels.efficiency || 0);
  const duration = 0.5 + 0.1 * (levels.duration || 0);
  const hunts = duration * efficiency;
  const radarLevel = levels.radar || 0;
  const radarPct = radarLevel * 0.00000004 * 100;
  const auto = parsed?.autohunt || { animals: 0, essence: 0, xp: 0, lucent: 0 };
  // Max Autohunt sudah total per autohunt.
  const expected = (auto.animals || 0) * (1 + radarPct / 100);
  const baseTotal = random
    ? Math.max(0, Math.round(expected + (Math.random() * 2 - 1) * Math.sqrt(expected) * 2))
    : Math.round(expected);
  const cpatreonExpected = baseTotal * CPATREON_RATE;
  const cpatreonCount = cpatreon && Math.random() < (1 - Math.exp(-cpatreonExpected)) ? 1 : 0;
  const total = baseTotal + cpatreonCount;
  const byRank = {};
  let allocated = 0;
  SIM_RANKS.forEach(rank => {
    const rate = rank.key === 'bot' ? radarLevel / 25000000 : rank.rate;
    byRank[rank.key] = Math.max(0, Math.round(baseTotal * rate));
    allocated += byRank[rank.key];
  });
  return {
    total, baseTotal, cpatreonCount, hunts, efficiency, duration, radarLevel, radarPct, cpatreon,
    essence: Math.round(auto.essence || 0),
    cowoncy: Math.round(auto.lucent || 0),
    xp: Math.round(auto.xp || 0),
    byRank, auto,
  };
}
const UNICODE_RANKS = new Set(['uncommon', 'rare', 'epic', 'mythic']);
const UNICODE_EMOJI = {
  snail: '🐌', crocodile: '🐊', bee: '🐝', beetle: '🪲', bug: '🐛',
  mouse: '🐭', chipmunk: '🐿️', rooster: '🐓',
  cow2: '🐄', pig2: '🐖', sheep: '🐑', cat2: '🐈', dog2: '🐕',
  penguin: '🐧', elephant: '🐘', tiger2: '🐅', whale: '🐋',
  dove: '🕊️', dragon: '🐉', ghost: '👻', snowman2: '⛄', unicorn: '🦄',
  baby_chick: '🐤', rabbit2: '🐇', deer: '🦌', squid: '🦑', eagle: '🦅',
};
function petEmoji(rankKey, animalKey) {
  if (!animalKey) return '';
  if (UNICODE_RANKS.has(rankKey)) {
    const key = String(animalKey);
    return UNICODE_EMOJI[key]
      || UNICODE_EMOJI[key.replace(/ /g, '_')]
      || UNICODE_EMOJI[key.split(' ')[0]]
      || `:${key}:`;
  }
  const prefix = RANK_PREFIX[rankKey];
  if (!prefix) return '';
  try {
    const row = animalDexStorage.getDb().prepare('SELECT app_token FROM emoji_map WHERE app_token LIKE ? LIMIT 1').get(`<:${prefix}${animalKey}:%`);
    return row?.app_token || '';
  } catch { return ''; }
}
async function buildSimulationEmbed(sim, name) {
  const lines = [];
  for (const rank of SIM_RANKS) {
    const total = sim.byRank[rank.key] || 0;
    if (!total) continue;
    const animals = animalRanks.animals.filter(animal => animal.rank === rank.key);
    if (!animals.length) continue;
    const resolved = animals.map(animal => animalDexStorage.resolveAnimal(animal.key) || animal);
    const emojiMap = await animalDex.mirrorEmojiTokens(resolved.map(animalDex.animalEmoji).filter(Boolean));
    const labels = new Map();
    for (const animal of resolved) {
      const raw = animalDex.applyEmojiMap(animalDex.animalEmoji(animal), emojiMap);
      const nameEmoji = String(animal.name).match(/:[^:]+:/)?.[0];
      const emoji = raw || (nameEmoji ? nameEmoji.replace(/ /g, '_') : `:${String(animal.key).replace(/ /g, '_')}:`);
      if (!labels.has(emoji)) labels.set(emoji, emoji);
    }
    const perAnimal = Math.round(total / labels.size);
    if (perAnimal <= 0) continue;
    const list = [...labels.values()].map(emoji => `${emoji}${toSuperscript(perAnimal)}`).join(' · ');
    const rankEmoji = rank.threshold != null
      ? battleEmoji.rankEmoji(rank.threshold)
      : (petRanks.RANK_EMOJI[rank.key] || '');
    lines.push(`${rankEmoji} **|** ${list}`);
  }
  if (sim.cpatreon && sim.cpatreonCount) {
    const pool = animalRanks.animals.filter(animal => animal.rank === 'cpatreon');
    const pick = pool[Math.floor(Math.random() * pool.length)];
    if (pick) {
      const resolvedPick = animalDexStorage.resolveAnimal(pick.key) || pick;
      const emojiMap = await animalDex.mirrorEmojiTokens([animalDex.animalEmoji(resolvedPick)].filter(Boolean));
      const emoji = animalDex.applyEmojiMap(animalDex.animalEmoji(resolvedPick), emojiMap) || `:${String(pick.key).replace(/ /g, '_')}:`;
      lines.push(`${CPATREON_EMOJI} **|** ${emoji}${toSuperscript(sim.cpatreonCount)}`);
    }
  }
  const embed = new EmbedBuilder()
    .setColor(0x5865F2)
    .setAuthor({ name: `${name || 'Kamu'} found ${formatNumber(sim.total)} animals!` })
    .setDescription(lines.join('\n') || 'Tidak ada hewan.');
  embed.addFields({ name: 'Earnings', value: `**Lucent** <:8lucent:1564898436120059976>: \`${formatNumber(sim.cowoncy)}\`\n**Essence:** \`${formatNumber(sim.essence)}\``, inline: false });
  embed.setFooter({ text: `${sim.cpatreon ? 'Cpatreon aktif' : 'No patreon'} | Radar level ${sim.radarLevel} (${Math.round(sim.radarPct * 100) / 100}%)` });
  return embed;
}
function buildSimButtons(sessionId) {
  return [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`hbcalc:sim:${sessionId}`).setLabel('Simulasi').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`hbcalc:sim:${sessionId}:cpatreon`)
      .setLabel('Simulasi')
      .setEmoji({ id: '1579708081334653002', name: 'cpatreon', animated: true })
      .setStyle(ButtonStyle.Secondary),
  )];
}
function isButton(customId) {
  return typeof customId === 'string' && customId.startsWith('hbcalc:sim:');
}
async function handleButton(i) {
  try {
    const [, , sessionId, flag] = String(i.customId).split(':');
    const session = sessions.get(sessionId);
    if (!session) {
      await i.reply({ content: 'Sesi simulasi kedaluwarsa. Jalankan `hbcalc` lagi.', flags: MessageFlags.Ephemeral }).catch(() => {});
      return;
    }
    const sim = simulate(session.parsed, { cpatreon: flag === 'cpatreon', random: true });
    const name = i.member?.displayName || i.user?.username;
    await i.update({ embeds: [await buildSimulationEmbed(sim, name)], components: buildSimButtons(sessionId) }).catch(() => {});
  } catch (error) {
    console.error('[HuntBotCalc] button:', error);
  }
}

function numberFrom(value) {
  if (value == null) return null;
  const n = Number(String(value).replace(/[.,]/g, '').replace(/[^\d-]/g, ''));
  return Number.isFinite(n) ? n : null;
}

function decimalFrom(value) {
  if (value == null) return null;
  // Titik = pemisah ribuan (3.096 -> 3096); koma = desimal (1,875 -> 1.875).
  const n = Number(String(value).replace(/[^\d.,-]/g, '').replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

const SUPERSCRIPT_DIGITS = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
function toSuperscript(value) {
  return String(Math.max(0, Math.trunc(Number(value) || 0))).padStart(3, '0')
    .split('').map(digit => SUPERSCRIPT_DIGITS[digit] || digit).join('');
}

function formatNumber(value) {
  return Number(value || 0).toLocaleString('id-ID');
}

function componentTexts(components = []) {
  const out = [];
  for (const raw of components || []) {
    const component = raw?.data && raw.data.type ? raw.data : raw;
    if (!component || typeof component !== 'object') continue;
    if (component.type === 10 && typeof component.content === 'string') out.push(component.content);
    if (Array.isArray(component.components)) out.push(...componentTexts(component.components));
  }
  return out;
}

function embedTexts(embeds = []) {
  const out = [];
  for (const raw of embeds || []) {
    const embed = raw?.data || raw;
    if (!embed || typeof embed !== 'object') continue;
    for (const key of ['title', 'description', 'author', 'footer']) {
      if (typeof embed[key] === 'string') out.push(embed[key]);
      if (embed[key] && typeof embed[key] === 'object' && typeof embed[key].name === 'string') out.push(embed[key].name);
      if (embed[key] && typeof embed[key] === 'object' && typeof embed[key].text === 'string') out.push(embed[key].text);
    }
    for (const field of embed.fields || []) {
      if (typeof field?.name === 'string') out.push(field.name);
      if (typeof field?.value === 'string') out.push(field.value);
    }
  }
  return out;
}

function messageData(message) {
  if (!message) return {};
  if (typeof message.toJSON === 'function') {
    try {
      const json = message.toJSON();
      if (json && typeof json === 'object') return json;
    } catch { /* fallback ke bentuk mentah */ }
  }
  return message.message || message;
}

function messageText(message) {
  const data = messageData(message);
  const parts = [];
  if (typeof data.content === 'string' && data.content) parts.push(data.content);
  parts.push(...componentTexts(data.components || data.message?.components || []));
  parts.push(...embedTexts(data.embeds || []));
  return parts.join('\n');
}

function parseHuntBotMessage(message) {
  const data = messageData(message);
  const text = messageText(data);
  if (!text) return null;
  // Judul/intro boleh hilang; Essence/Autohunt/Gain tetap menandai kartu HuntBot
  // dan membedakannya dari kartu tim Lucy yang juga punya beberapa `Lv`.
  if (!/(?:HuntBot|Huntbot|Max\s+Autohunt|Animal\s+Essence|Essence\s+Hewan|Gain[^\n]*essence\s*\/\s*H)/i.test(text)) return null;
  const parsedTraits = parseTraits(text);
  if (!parsedTraits) return null;
  const traits = parsedTraits.map((value, index) => ({
    key: TRAITS[index].key,
    label: TRAITS[index].label,
    ...value,
  }));

  let ownedEssence = null;
  const essenceMatch = text.match(/(?:Animal\s+Essence|Essence\s+Hewan)[^\n`]*`([\d,.]+)`/i)
    || text.match(/(?:Animal\s+Essence|Essence\s+Hewan)[^\n]*?`([\d,.]+)`/i);
  if (essenceMatch) ownedEssence = numberFrom(essenceMatch[1]);
  if (ownedEssence == null) {
    const line = text.split('\n').find(value => /essence/i.test(value) && !/max\s+autohunt/i.test(value) && /`[\d,.]+`/.test(value));
    const fallback = line?.match(/`([\d,.]+)`/);
    if (fallback) ownedEssence = numberFrom(fallback[1]);
  }

  const autohunt = parseAutohunt(text);

  const gainMatch = text.match(/Gain[^\n`]*`?([\d,.]+)\s*essence\s*\/\s*H/i);
  const gainPerHour = gainMatch ? numberFrom(gainMatch[1]) : null;

  return {
    traits,
    ownedEssence,
    autohunt,
    gainPerHour,
    sourceMessageId: data.id || message?.id || null,
    sourceChannelId: data.channelId || message?.channelId || null,
    text,
  };
}

// Hasil satu hunt (Max Autohunt). Format lama menulis semuanya dalam satu baris
// `Max Autohunt saat ini: 3,096 hewan, 64,500 essence, dan 90,300 xp untuk 15,480
// lucent`; format revamp memecahnya jadi baris `Sekali berburu maksimal ·
// `15,480 lucent`` dan `-# 3,096 hewan · 64,500 essence · 90,300 XP`.
function parseAutohunt(text) {
  const lines = String(text).split('\n');
  const legacy = String(text).match(/Max\s+Autohunt[^\n]*?([\d,.]+)\s*hewan[^\n]*?([\d,.]+)\s*essence[^\n]*?([\d,.]+)\s*xp[^\n]*?([\d,.]+)\s*lucent/i);
  if (legacy) {
    return {
      animals: numberFrom(legacy[1]),
      essence: numberFrom(legacy[2]),
      xp: numberFrom(legacy[3]),
      lucent: numberFrom(legacy[4]),
    };
  }
  // Baris "per hunt" harus memuat hewan + essence + xp sekaligus; baris
  // `🐾 **1,932** hewan` (jumlah hewan dimiliki) tidak ikut terpilih.
  const perHunt = lines.find(line => /hewan/i.test(line) && /essence/i.test(line) && /\bxp\b/i.test(line));
  if (!perHunt) return null;
  const animals = perHunt.match(/([\d,.]+)\s*hewan/i);
  const essence = perHunt.match(/([\d,.]+)\s*essence/i);
  const xp = perHunt.match(/([\d,.]+)\s*xp\b/i);
  const lucentLine = lines.find(line => /lucent/i.test(line) && /[\d,.]/.test(line)
    && !/hewan|essence|\bxp\b/i.test(line));
  const lucent = lucentLine?.match(/([\d,.]+)\s*lucent/i);
  if (!animals || !essence || !xp || !lucent) return null;
  return {
    animals: numberFrom(animals[1]),
    essence: numberFrom(essence[1]),
    xp: numberFrom(xp[1]),
    lucent: numberFrom(lucent[1]),
  };
}

function targetValue(raw, current, trait) {
  if (raw == null) return trait.max;
  const text = String(raw).trim();
  if (/^max$/i.test(text)) return trait.max;
  const relative = text.startsWith('+');
  const value = Number(text.replace(/^\+/, '').replace(/,/g, ''));
  if (!Number.isFinite(value)) return current;
  return Math.max(0, Math.min(trait.max, Math.trunc(relative ? current + value : value)));
}

function calculate(parsed, options = {}) {
  const targets = options.targets || {};
  const hasSpecific = Object.keys(targets).length > 0;
  const rows = TRAITS.map((trait, index) => {
    const current = parsed.traits[index];
    const level = Math.max(0, Math.min(trait.max, current.level));
    let target;
    if (Object.hasOwn(targets, trait.key)) target = targetValue(targets[trait.key], level, trait);
    else if (options.all != null) target = targetValue(options.all, level, trait);
    else if (hasSpecific) target = level;
    else target = trait.max;
    target = Math.max(0, Math.min(trait.max, target));

    const currentXp = cumulativeXp(level, trait) + current.currentXp;
    const targetXp = cumulativeXp(target, trait);
    return {
      key: trait.key,
      label: trait.label,
      level,
      target,
      max: trait.max,
      currentXp,
      targetXp,
      cost: Math.max(0, targetXp - currentXp),
    };
  });

  const total = rows.reduce((sum, row) => sum + row.cost, 0);
  const owned = options.ownedEssence != null ? options.ownedEssence : parsed.ownedEssence;
  const remaining = owned == null ? total : Math.max(0, total - owned);

  const labels = [];
  if (options.all != null) labels.push('ALL ' + targetValue(options.all, 0, TRAITS[0]) + (String(options.all).startsWith('+') ? ' (relatif)' : ''));
  for (const [key, value] of Object.entries(targets)) {
    labels.push((TRAIT_BY_KEY.get(key)?.label || key) + ' ' + value);
  }
  const targetLabel = labels.length ? labels.join(', ') : 'MAX ALL';

  return { rows, total, owned, remaining, targetLabel, parsed, options };
}

function formatDuration(hours) {
  if (!Number.isFinite(hours) || hours < 0) return '(tidak tersedia)';
  const totalMinutes = Math.ceil(hours * 60);
  const days = Math.floor(totalMinutes / 1440);
  const rest = totalMinutes % 1440;
  const h = Math.floor(rest / 60);
  const m = rest % 60;
  if (days) return days + ' hari ' + h + ' jam';
  if (h) return h + ' jam ' + m + ' menit';
  return m + ' menit';
}

function equivalents(total, parsed) {
  const auto = parsed.autohunt;
  if (!auto || !(auto.essence > 0)) {
    return {
      hunts: null,
      animals: null,
      lucent: null,
      hours: parsed.gainPerHour > 0 ? total / parsed.gainPerHour : null,
    };
  }
  const hunts = total === 0 ? 0 : Math.ceil(total / auto.essence);
  return {
    hunts,
    animals: hunts * auto.animals,
    lucent: hunts * auto.lucent,
    hours: parsed.gainPerHour > 0 ? total / parsed.gainPerHour : null,
  };
}

function chunkLines(lines, max = 1800) {
  const pages = [];
  let current = [];
  let size = 0;
  for (const line of lines) {
    const text = String(line);
    if (text.length > max) {
      if (current.length) { pages.push(current.join('\n')); current = []; size = 0; }
      for (let offset = 0; offset < text.length; offset += max) pages.push(text.slice(offset, offset + max));
      continue;
    }
    if (size + text.length + 1 > max && current.length) {
      pages.push(current.join('\n'));
      current = [];
      size = 0;
    }
    current.push(text);
    size += text.length + 1;
  }
  if (current.length) pages.push(current.join('\n'));
  return pages.length ? pages : [''];
}

function buildCalculationEmbeds(calc) {
  const rows = calc.rows.map(row => [
    row.label.padEnd(11),
    String(row.level).padStart(4),
    String(row.target).padStart(6),
    formatNumber(row.cost).padStart(16),
  ].join(' '));
  const eq = equivalents(calc.total, calc.parsed);
  const lines = [
    '**Target:** ' + calc.targetLabel,
    '```text',
    'Trait        Lvl Target            Butuh',
    ...rows,
    '```',
    '**Total:** ' + formatNumber(calc.total) + ' essence',
    '**Dimiliki:** ' + (calc.owned == null ? '(tidak tersedia)' : formatNumber(calc.owned) + ' essence'),
    '**Sisa:** ' + formatNumber(calc.remaining) + ' essence',
    '',
    '**Ekuivalen**',
  ];
  if (eq.hunts == null) {
    lines.push('🐾 Hewan/hunt: (data Max Autohunt tidak ditemukan)');
    lines.push('💎 Lucent: (data Max Autohunt tidak ditemukan)');
  } else {
    lines.push('🐾 Hewan: **' + formatNumber(eq.animals) + '** (' + formatNumber(eq.hunts) + ' hunt)');
    lines.push('💎 Lucent: **' + formatNumber(eq.lucent) + '**');
  }
  lines.push('🕒 Waktu: **' + formatDuration(eq.hours) + '**' + (calc.parsed.gainPerHour ? ' (gain ' + formatNumber(calc.parsed.gainPerHour) + ' essence/jam)' : ''));
  if (calc.options?.animals && calc.parsed.autohunt) {
    const auto = calc.parsed.autohunt;
    lines.push('-# 1 hunt = ' + formatNumber(auto.animals) + ' hewan, ' + formatNumber(auto.essence) + ' essence, ' + formatNumber(auto.xp) + ' xp, ' + formatNumber(auto.lucent) + ' lucent');
  }

  const pages = chunkLines(lines);
  return pages.map((description, index) => new EmbedBuilder()
    .setColor(0x5865F2)
    .setTitle(index === 0 ? '📊 HuntBot Calculator' : '📊 HuntBot Calculator — lanjutan')
    .setDescription(description)
    .setFooter({ text: pages.length > 1 ? 'Halaman ' + (index + 1) + '/' + pages.length : 'MAX ALL = 451.002.857.406 essence' }));
}

function helpEmbed() {
  return new EmbedBuilder()
    .setColor(0x5865F2)
    .setTitle('📊 HuntBot Calculator')
    .setDescription([
      'Hitung kebutuhan essence HuntBot sampai MAX ALL atau target level tertentu.',
      '',
      '**Sumber pesan**',
      'Balas pesan HuntBot, kirim link/ID pesan, atau kosongkan untuk pesan HuntBot terakhir di channel.',
      '',
      '**Opsi**',
      '`all=100` — target semua trait ke level 100',
      '`radar=250` — target Radar ke level 250',
      '`radar=+25` — tambah 25 level dari level Radar sekarang',
      '`essence=1000000` — timpa owned essence dari embed',
      '`animals` — tampilkan rincian 1 hunt (hewan/essence/xp/lucent)',
      'Reaksi 📊 pada pesan HuntBot juga langsung menghitung MAX ALL.',
      '`help` — panduan ini',
      '',
      'Contoh: `!hbcalc`, `!hbcalc radar=250`, `!hbcalc all=100`, `!hbcalc radar=+25`',
    ].join('\n'));
}

function parseCommand(content, prefix) {
  const text = String(content || '');
  const prefixes = [...new Set([prefix, '!'].filter(Boolean))];
  for (const candidate of prefixes) {
    if (!text.toLowerCase().startsWith(String(candidate).toLowerCase())) continue;
    const rest = text.slice(String(candidate).length).trim();
    const match = rest.match(/^hbcalc(?:\s+(.*))?$/i);
    if (match) return { args: (match[1] || '').trim().split(/\s+/).filter(Boolean) };
  }
  return null;
}

function parseOptions(args = []) {
  const options = { targets: {}, all: null, ownedEssence: null, animals: false, help: false, source: null };
  for (const arg of args) {
    const lower = arg.toLowerCase();
    if (lower === 'help') { options.help = true; continue; }
    if (lower === 'animals') { options.animals = true; continue; }
    if (/^\d{17,20}$/.test(arg)) { options.source = { type: 'id', id: arg }; continue; }
    const link = arg.match(/^<?https?:\/\/(?:www\.)?discord(?:app)?\.com\/channels\/(\d+)\/(\d+)\/(\d+)>?$/i);
    if (link) { options.source = { type: 'link', guildId: link[1], channelId: link[2], messageId: link[3] }; continue; }
    const pair = arg.match(/^([a-z]+)=(.+)$/i);
    if (!pair) return { error: 'Opsi tidak dikenal: `' + arg + '`. Gunakan `hbcalc help`.' };
    const key = pair[1].toLowerCase();
    const value = pair[2];
    if (key === 'all') { options.all = value; continue; }
    if (key === 'essence') {
      const n = numberFrom(value);
      if (n == null) return { error: 'Nilai essence tidak valid.' };
      options.ownedEssence = n;
      continue;
    }
    const traitKey = TRAIT_ALIASES[key];
    if (traitKey) { options.targets[traitKey] = value; continue; }
    return { error: 'Opsi tidak dikenal: `' + arg + '`. Gunakan `hbcalc help`.' };
  }
  return options;
}

async function getChannel(client, channelId) {
  if (!client?.channels) return null;
  if (client.channels.cache?.get) {
    const cached = client.channels.cache.get(channelId);
    if (cached) return cached;
  }
  if (client.channels.fetch) return client.channels.fetch(channelId).catch(() => null);
  return null;
}

async function fetchMessage(channel, messageId) {
  if (!channel?.messages?.fetch) return null;
  try { return await channel.messages.fetch(messageId); }
  catch { return null; }
}

async function fetchRecent(channel) {
  if (!channel?.messages?.fetch) return null;
  try { return await channel.messages.fetch({ limit: 50 }); }
  catch { return null; }
}

async function resolveSource(message, options) {
  const source = options.source;
  if (source?.type === 'link') {
    const channel = await getChannel(message.client, source.channelId);
    const found = await fetchMessage(channel, source.messageId);
    return found ? { message: found, via: 'link' } : null;
  }
  if (source?.type === 'id') {
    const found = await fetchMessage(message.channel, source.id);
    return found ? { message: found, via: 'id' } : null;
  }
  if (message.reference?.resolved) return { message: message.reference.resolved, via: 'reply' };
  if (message.reference?.messageId) {
    const found = await fetchMessage(message.channel, message.reference.messageId);
    if (found) return { message: found, via: 'reply' };
  }
  const collection = await fetchRecent(message.channel);
  if (!collection) return null;
  const messages = typeof collection.values === 'function' ? [...collection.values()] : Object.values(collection);
  for (const candidate of messages) {
    if (candidate?.id === message.id) continue;
    const parsed = parseHuntBotMessage(candidate);
    if (parsed) return { message: candidate, via: 'channel' };
  }
  return null;
}

function strictPayload(payload) {
  return { ...payload, allowedMentions: { parse: [], repliedUser: false } };
}

async function sendPages(target, embeds, session = null) {
  if (!embeds.length) return;
  let sessionId = null;
  if (session) {
    sessionId = newId();
    sessions.set(sessionId, { ...session, id: sessionId, at: Date.now() });
    pruneSessions();
  }
  const components = sessionId ? buildSimButtons(sessionId) : [];
  const first = strictPayload({ embeds: [embeds[0]], components });
  if (target?.reply) await target.reply(first);
  else if (target?.channel?.send) await target.channel.send(first);
  for (const embed of embeds.slice(1)) {
    if (target?.channel?.send) await target.channel.send(strictPayload({ embeds: [embed] }));
  }
}

async function sendText(target, content) {
  const payload = strictPayload({ content });
  if (target?.reply) await target.reply(payload);
  else if (target?.channel?.send) await target.channel.send(payload);
}

async function handleMessage(message) {
  if (!message || message.author?.bot) return false;
  const prefix = (message.guildId && getGuildSettings(message.guildId).prefix) || DEFAULT_PREFIX;
  const command = parseCommand(message.content, prefix);
  if (!command) return false;

  const options = parseOptions(command.args);
  if (options.error) { await sendText(message, options.error); return true; }
  if (options.help) { await sendPages(message, [helpEmbed()]); return true; }

  const source = await resolveSource(message, options);
  if (!source) {
    await sendText(message, 'Pesan HuntBot tidak ditemukan. Balas pesan HuntBot, kirim link/ID, atau jalankan di channel yang punya pesan HuntBot.');
    return true;
  }
  const parsed = parseHuntBotMessage(source.message);
  if (!parsed) {
    await sendText(message, 'Pesan sumber bukan kartu HuntBot yang bisa dibaca.');
    return true;
  }
  const calc = calculate(parsed, options);
  await sendPages(message, buildCalculationEmbeds(calc), { parsed, calc });
  return true;
}

async function autoReact(message) {
  if (!message || message.author?.id !== LUCY_BOT_ID) return false;
  if (!parseHuntBotMessage(message)) return false;
  try {
    await message.react(REACTION);
    return true;
  } catch {
    return false;
  }
}

async function handleReaction(reaction, user) {
  if (!reaction || user?.bot || reaction.emoji?.name !== REACTION) return false;
  let message = reaction.message;
  if (message?.partial && message.fetch) message = await message.fetch();
  const parsed = parseHuntBotMessage(message);
  if (!parsed) return false;
  const calc = calculate(parsed, {});
  await sendPages(message, buildCalculationEmbeds(calc), { parsed, calc });
  return true;
}

module.exports = {
  REACTION, LUCY_BOT_ID, TRAITS, MAX_ALL, cumulativeXp, parseHuntBotMessage,
  calculate, equivalents, buildCalculationEmbeds, helpEmbed, parseCommand, parseOptions,
  resolveSource, handleMessage, autoReact, handleReaction,
  simulate, buildSimulationEmbed, isButton, handleButton, sessions, SIM_RANKS,
};
