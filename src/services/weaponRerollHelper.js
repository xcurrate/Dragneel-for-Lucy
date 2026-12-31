// Helper reroll weapon Lucy: reaksi 📊 pada kartu reroll, lalu panel ringkasan
// current vs new (quality/passive) yang ikut ter-update setiap kartu diedit.
const { EmbedBuilder } = require('discord.js');
const passivesData = require('../data/passiveData');
const battleData = require('../data/battleData');
const battleEmoji = require('./battleEmoji');
const animalDex = require('./animalDex');
const dexStore = require('../utils/animalDexStorage');
const weaponCalc = require('./weaponCalc');

const LUCY_BOT_ID = process.env.LUCY_BOT_ID || '1438615298012872817';
const REROLL_EMOJI = '📊';
const UP = '<:up:1578887891201958068>';
const DOWN = '<:down:1578887648246894622>';
const EQUAL = '<:equal:1578887452343406633>';

// `${guildId}:${channelId}:${cardId}` -> { channelId, messageId }
const panels = new Map();
const rerollModes = new Map();
const MODE_TTL = 30 * 60 * 1000;

function modeKey(message, weaponId) {
  return `${message?.guildId || ''}:${message?.channelId || ''}:${String(weaponId || '').toUpperCase()}`;
}

function parseRerollCommand(content) {
  const match = /(?:^|\s)(?:lw|lucy\s+weapon)\s+rr\s+([a-z0-9]+)\s*([sp])?\b/i.exec(String(content || ''));
  if (!match) return null;
  return { id: match[1].toUpperCase(), mode: (match[2] || 'p').toLowerCase() === 's' ? 'stat' : 'passive' };
}

function pruneModes(now = Date.now()) {
  for (const [key, value] of rerollModes) {
    if (now - value.at > MODE_TTL) rerollModes.delete(key);
  }
}

function keyOf(message) {
  return `${message?.guildId || ''}:${message?.channelId || ''}:${message?.id || ''}`;
}

function nestedComponents(raw, component) {
  if (Array.isArray(component?.components)) return component.components;
  if (Array.isArray(raw?.components)) return raw.components;
  return [];
}

function componentTexts(components = [], out = []) {
  for (const raw of components || []) {
    const component = raw?.data && raw.data.type ? raw.data : raw;
    if (!component || typeof component !== 'object') continue;
    if (component.type === 10 && typeof component.content === 'string') out.push(component.content);
    if (component.type === 12 && Array.isArray(component.items)) {
      for (const item of component.items) if (typeof item?.description === 'string') out.push(item.description);
    }
    const nested = nestedComponents(raw, component);
    if (nested.length) componentTexts(nested, out);
  }
  return out;
}

function componentCustomIds(components = [], out = []) {
  for (const raw of components || []) {
    const component = raw?.data && raw.data.type ? raw.data : raw;
    if (!component || typeof component !== 'object') continue;
    if (typeof component.custom_id === 'string') out.push(component.custom_id);
    if (typeof component.customId === 'string') out.push(component.customId);
    const nested = nestedComponents(raw, component);
    if (nested.length) componentCustomIds(nested, out);
  }
  return out;
}

function findButtonEmoji(components, customId) {
  for (const raw of components || []) {
    const component = raw?.data && raw.data.type ? raw.data : raw;
    if (!component || typeof component !== 'object') continue;
    const id = component.custom_id || component.customId;
    if (id === customId && component.emoji) {
      if (component.emoji.id) return `<${component.emoji.animated ? 'a' : ''}:${component.emoji.name}:${component.emoji.id}>`;
      if (component.emoji.name) return component.emoji.name;
    }
    const nested = nestedComponents(raw, component);
    if (nested.length) {
      const found = findButtonEmoji(nested, customId);
      if (found) return found;
    }
  }
  return null;
}

function componentEmojiTokens(components = [], out = []) {
  for (const raw of components || []) {
    const component = raw?.data && raw.data.type ? raw.data : raw;
    if (!component || typeof component !== 'object') continue;
    if (component.emoji?.id) out.push(`<${component.emoji.animated ? 'a' : ''}:${component.emoji.name}:${component.emoji.id}>`);
    const nested = nestedComponents(raw, component);
    if (nested.length) componentEmojiTokens(nested, out);
  }
  return out;
}

function isRerollCard(message) {
  if (!message || message.author?.id !== LUCY_BOT_ID) return false;
  const joined = componentTexts(message.components).join('\n');
  if (!/\*\*\s*`?\[CURRENT\]`?\s*\*\*/.test(joined) || !/\*\*\s*`?\[NEW\]`?\s*\*\*/.test(joined)) return false;
  const ids = componentCustomIds(message.components);
  return ids.includes('rr_reroll') || ids.includes('rr_confirm');
}

function firstNumber(text, regexes) {
  for (const regex of regexes) {
    const match = regex.exec(String(text || ''));
    if (!match) continue;
    const value = Number(match[1]);
    if (Number.isFinite(value)) return value;
  }
  return null;
}

function parseBlock(text) {
  const emojiMatch = /<(a?):(\w+):(\d+)>\s*\*\*\s*`?\[(?:CURRENT|NEW)\]`?\s*\*\*/.exec(text);
  const emoji = emojiMatch ? `<${emojiMatch[1] ? 'a' : ''}:${emojiMatch[2]}:${emojiMatch[3]}>` : null;
  const rawName = (/\*\*\s*`?\[(?:CURRENT|NEW)\]`?\s*\*\*\s*(.+?)(?:\s*\||\s*\n)\s*\*\*ID:\*\*/.exec(text) || [])[1]?.trim() || null;
  // Nama di kartu bisa diawali wear (mis. "Decent Bleeding Gaze").
  const name = rawName ? rawName.replace(/^(?:Pristine|Decent|Worn|Broken|Good)\s+/i, '') : null;
  const id = (/\*\*ID:\*\*\s*`([^`]+)`/.exec(text) || [])[1] || null;
  const quality = firstNumber(text, [
    /\*\*Kualitas:\*\*\s*(?:<a?:\w+:\d+>\s*)?(\d+(?:\.\d+)?)\s*%/,
    /\*\*Quality:\*\*\s*(?:<a?:\w+:\d+>\s*)?(\d+(?:\.\d+)?)\s*%/,
  ]);
  const wear = (/\*\*Kerusakan:\*\*\s*`([^`]+)`/.exec(text) || /\*\*Wear:\*\*\s*`([^`]+)`/.exec(text) || [])[1] || null;
  const cost = firstNumber(text, [/\*\*Biaya WP:\*\*\s*(\d+)/, /\*\*Weapon Cost:\*\*\s*(\d+)/]);
  const descriptionMatch = /\*\*__Description__\*\*\s*([\s\S]+?)(?:\n\s*\n|$)/.exec(text)
    || /\*\*(?:Deskripsi|Description):?\*\*\s*([\s\S]+?)(?:\n\s*\n|$)/.exec(text)
    || /(?:^|\n)\s*#{1,3}\s*_{0,2}Deskripsi_{0,2}\s*\n([\s\S]+?)(?=\n\s*>?\s*<a?:\w+:\d+>\s*(?:__)?\*\*|\n\s*-\s*Rekomendasi|$)/.exec(text);
  const description = descriptionMatch ? descriptionMatch[1].replace(/\s+/g, ' ').trim() : null;
  const descriptionValue = description ? firstNumber(description, [/\*\*([\d.]+)%\*\*/, /\*\*([\d.]+)\*\*\s*%/, /\*\*([\d.]+)\*\*/]) : null;
  const descriptionValues = description
    ? [...description.matchAll(/\*\*([\d.]+)%\*\*/g)].map(m => Number(m[1])).filter(Number.isFinite)
    : [];
  const entries = [];
  for (const line of String(text || '').split('\n')) {
    const match = /^>?\s*<(a?):(\w+):(\d+)>\s*(?:__)?\*\*(?:__)?([^*]+?)\s*(?:__)?\*\*(?:__)?\s*-\s*([\s\S]*)/.exec(line.trim());
    if (!match) continue;
    const entryName = match[4].trim();
    if (/^defense buff$/i.test(entryName)) continue;
    const values = [...match[5].matchAll(/\*\*([\d.]+)(?:%\*\*|\*\*\s*%|\*\*)/g)]
      .map(value => ({ value: Number(value[1]), percent: value[0].includes('%') }))
      .filter(value => Number.isFinite(value.value));
    entries.push({
      emoji: `<${match[1] ? 'a' : ''}:${match[2]}:${match[3]}>`,
      name: entryName,
      value: values[0]?.value ?? null,
      values: values.map(item => item.value),
      percents: values.map(item => item.percent),
      percent: values[0]?.percent ?? true,
    });
  }
  return { emoji, name, id, quality, wear, cost, description, descriptionValue, descriptionValues, entries, passives: entries };
}

function parseRerollCard(message) {
  if (!isRerollCard(message)) return null;
  const texts = componentTexts(message.components);
  const joined = texts.join('\n');
  const ci = texts.findIndex(text => /\*\*\s*`?\[CURRENT\]`?\s*\*\*/.test(text));
  const ni = texts.findIndex(text => /\*\*\s*`?\[NEW\]`?\s*\*\*/.test(text));
  if (ci < 0 || ni < 0) return null;
  // Kartu baru memecah blok jadi beberapa komponen; ambil seluruh rentang blok.
  const currentText = texts.slice(ci, ni > ci ? ni : undefined).join('\n');
  const newText = texts.slice(ni).join('\n');
  return {
    shardEmoji: findButtonEmoji(message.components, 'rr_shards') || findButtonEmoji(message.components, 'rr_count'),
    shards: firstNumber(joined, [/(\d+)\s*(?:<a?:\w+:\d+>\s*)?Weapon Shards/i]),
    changes: firstNumber(joined, [/Reroll Changes:\s*(\d+)/i]),
    attempts: firstNumber(joined, [/Reroll Attempts:\s*(\d+)/i]),
    current: parseBlock(currentText),
    new: parseBlock(newText),
  };
}

function passivePercentile(name, value) {
  if (!Number.isFinite(value)) return null;
  const def = passivesData.get(name);
  if (!def || !Array.isArray(def.qualityList) || !def.qualityList.length) return null;
  // Pasif bertingkat tidak punya persentil linier; tier-nya dipakai lewat
  // `passiveRank`.
  if (Array.isArray(def.rankValues) && def.rankValues.length) return null;
  const [a, b] = def.qualityList[0];
  const lo = Math.min(Number(a), Number(b));
  const hi = Math.max(Number(a), Number(b));
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi === lo) return null;
  return Math.max(0, Math.min(100, ((value - lo) / (hi - lo)) * 100));
}

// Nama tier untuk pasif bertingkat (Sturdy): 1% = Common, 10% = Fabled.
function passiveRank(name, value) {
  if (!Number.isFinite(value)) return null;
  const def = passivesData.get(name);
  if (!def || !Array.isArray(def.rankValues) || !def.rankValues.length) return null;
  let best = 0;
  def.rankValues.forEach((candidate, index) => {
    if (Math.abs(candidate - value) < Math.abs(def.rankValues[best] - value)) best = index;
  });
  return battleEmoji.RANK_NAMES[best] || null;
}

function deltaEmoji(next, previous) {
  if (!Number.isFinite(next) || !Number.isFinite(previous)) return '';
  if (next > previous) return UP;
  if (next < previous) return DOWN;
  return EQUAL;
}

function passiveLines(list = []) {
  return list.map(passive => {
    const percentile = passivePercentile(passive.name, passive.value);
    const rank = passiveRank(passive.name, passive.value);
    const suffix = rank ? ` (${rank})` : (percentile == null ? '' : ` (${Math.round(percentile)}%)`);
    // Pasif tanpa angka di kartu cukup ditampilkan namanya; angka tanpa "%" di
    // kartu juga tidak diberi "%".
    if (!Number.isFinite(passive.value)) return `${passive.emoji} **${passive.name}**`;
    const unit = passive.percent === false ? '' : '%';
    return `${passive.emoji} **${passive.name}** — **${passive.value}${unit}**${suffix}`;
  }).join('\n') || '-';
}

function bestPercentile(list = []) {
  const values = list.map(passive => passivePercentile(passive.name, passive.value)).filter(value => value != null);
  return values.length ? Math.max(...values) : null;
}

function statRange(entry) {
  const list = entry?.qualityList;
  if (!Array.isArray(list) || !list.length) return null;
  const [a, b] = list[0];
  return Number.isFinite(Number(a)) && Number.isFinite(Number(b)) ? [Number(a), Number(b)] : null;
}

function rangeText(range) {
  return range ? `${range[0]}-${range[1]}` : '?';
}

function valuePercentile(value, range) {
  if (!Number.isFinite(value) || !range) return null;
  const [start, end] = range;
  if (end === start) return 100;
  return Math.max(0, Math.min(100, ((value - start) / (end - start)) * 100));
}

function classifyEntries(block, weapon) {
  const buffMap = new Map();
  for (const id of weapon?.buffList || []) {
    const buff = battleData.buffById(id);
    if (buff) buffMap.set(String(buff.name).toLowerCase(), buff);
  }
  const buffs = [];
  const passives = [];
  for (const entry of block?.entries || block?.passives || []) {
    const entryName = String(entry.name).toLowerCase();
    // Buff/debuff (mis. Leech, Pest) bukan pasif meski tampil di kartu.
    const buff = buffMap.get(entryName)
      || (battleData.buffs() || []).find(b => String(b.name).toLowerCase() === entryName);
    if (buff) {
      buffs.push({ ...entry, def: buff, ranges: buff.qualityList || [] });
      continue;
    }
    const passive = passivesData.get(entry.name);
    // Sub-efek seperti Pest bukan pasif resmi; ambil range dari buff yang namanya sama.
    const subBuff = passive ? null : (battleData.buffs() || []).find(b => String(b.name).toLowerCase() === String(entry.name).toLowerCase());
    passives.push({ ...entry, def: passive || null, ranges: passive?.qualityList || subBuff?.qualityList || [] });
  }
  return { buffs, passives };
}

function statLine(emoji, value, range, compareValue, compareRange) {
  const percentile = valuePercentile(value, range);
  const comparePercentile = valuePercentile(compareValue, compareRange);
  const delta = deltaEmoji(
    percentile != null ? percentile : value,
    comparePercentile != null ? comparePercentile : compareValue,
  );
  const prefix = delta ? delta + ' ' : '';
  const percentileText = percentile != null ? `: ${battleEmoji.rankEmoji(percentile)} ${Math.round(percentile)}%` : '';
  return `> ${prefix}${emoji || ''} **${value ?? '?'}** (${rangeText(range)}${percentileText})`;
}

function buffLabelEmoji(buff, index) {
  if (String(buff.name).toLowerCase() === 'thorn tether') return ['🌀', battleEmoji.statIcon('hp'), battleEmoji.statIcon('wp')][index] || '';
  return buff.emoji || '';
}

function breakdownLines(block, weapon, compareBlock) {
  const lines = [];
  if (block.cost != null) {
    // Sebagian senjata (mis. Bleeding Gaze) membayar biaya dengan HP, bukan WP.
    const manaStat = weapon?.manaStat || 'wp';
    const manaRange = weapon?.manaStat === 'hp' && weapon?.manaCostIndex != null
      ? (weapon.qualityList?.[weapon.manaCostIndex] || null)
      : (weapon?.manaRange || null);
    lines.push(statLine(battleEmoji.statIcon(manaStat), block.cost, manaRange, compareBlock?.cost, manaRange));
  }
  if (weapon?.ability?.stat) {
    const values = (block.descriptionValues && block.descriptionValues.length)
      ? block.descriptionValues
      : (block.descriptionValue != null ? [block.descriptionValue] : []);
    values.forEach((value, index) => {
      const abilityRange = weapon.qualityList?.[index] || null;
      const compareValue = compareBlock?.descriptionValues?.[index];
      lines.push(statLine(battleEmoji.statIcon(weapon.ability.stat), value, abilityRange, compareValue, abilityRange));
    });
  }
  // Senjata tanpa `ability.stat` menaruh beberapa stat di deskripsi (Armor of
  // Retribution: PR, MR, lalu persen damage yang dialihkan).
  if (!weapon?.ability?.stat && Array.isArray(weapon?.statKeys) && weapon.statKeys.length) {
    const values = (block.descriptionValues && block.descriptionValues.length)
      ? block.descriptionValues
      : (block.descriptionValue != null ? [block.descriptionValue] : []);
    const compareValues = (compareBlock?.descriptionValues && compareBlock.descriptionValues.length)
      ? compareBlock.descriptionValues
      : [];
    weapon.statKeys.forEach((key, index) => {
      const source = weapon.descSlots?.[index] ?? index;
      const range = weapon.qualityList?.[index] || null;
      lines.push(statLine(battleEmoji.statIcon(key), values[source], range, compareValues[source], range));
    });
  }
  const currentBuffs = classifyEntries(compareBlock, weapon).buffs;
  classifyEntries(block, weapon).buffs.forEach((buff, buffIndex) => {
    const compare = currentBuffs[buffIndex];
    (buff.values || []).forEach((value, index) => {
      const range = buff.ranges?.[index] || null;
      const compareRange = compare?.ranges?.[index] || range;
      lines.push(statLine(buffLabelEmoji(buff, index), value, range, compare?.values?.[index], compareRange));
    });
  });
  return lines.join('\n') || '-';
}

function passiveBreakdownLines(list = [], compareList = []) {
  const lines = [];
  list.forEach((passive, index) => {
    const def = passivesData.get(passive.name);
    const ranges = (passive.ranges && passive.ranges.length ? passive.ranges : def?.qualityList) || [];
    const values = (passive.values && passive.values.length ? passive.values : [passive.value]);
    const previous = compareList[index];
    const previousDef = previous ? passivesData.get(previous.name) : null;
    const previousRanges = (previous?.ranges && previous.ranges.length ? previous.ranges : previousDef?.qualityList) || [];
    const previousValues = (previous?.values && previous.values.length ? previous.values : [previous?.value]);
    values.forEach((value, i) => {
      const range = ranges[i] || ranges[0] || null;
      const previousValue = previousValues[i];
      const previousRange = previousRanges[i] || previousRanges[0] || range;
      const percentile = valuePercentile(value, range);
      const previousPercentile = valuePercentile(previousValue, previousRange);
      const delta = deltaEmoji(
        percentile != null ? percentile : value,
        previousPercentile != null ? previousPercentile : previousValue,
      );
      const prefix = delta ? delta + ' ' : '';
      const percentileText = percentile != null ? `: ${battleEmoji.rankEmoji(percentile)} ${Math.round(percentile)}%` : '';
      // Pasif bertingkat ditulis dengan nama tier; pasif tanpa rentang tidak
      // perlu "(?)" yang membingungkan.
      const rank = passiveRank(passive.name, value);
      const rangeSuffix = rank ? ` (${rank})` : (range ? ` (${rangeText(range)}${percentileText})` : '');
      lines.push(`> ${prefix}${passive.emoji} **${value ?? '?'}**${rangeSuffix}`);
    });
  });
  return lines.join('\n') || '-';
}

function resolveEmoji(token) {
  const id = /:(\d+)>/.exec(token || '')?.[1];
  if (!id) return token;
  try { return dexStore.getEmojiToken(id) || token; } catch { return token; }
}

function resolveCardEmojis(card) {
  card.shardEmoji = resolveEmoji(card.shardEmoji);
  for (const block of [card.current, card.new]) {
    block.emoji = resolveEmoji(block.emoji);
    for (const passive of block.passives) passive.emoji = resolveEmoji(passive.emoji);
  }
  return card;
}

function qualityRangeLines(block) {
  const calc = weaponCalc.calculate({
    name: block.name,
    code: block.id,
    quality: block.quality,
    wp: block.cost,
    descPcts: block.descriptionValue != null ? [block.descriptionValue] : [],
    lines: (block.entries || block.passives || []).map(entry => ({
      emoji: entry.emoji,
      name: entry.name,
      desc: (entry.values || []).map(value => `**${value}**`).join(' '),
    })),
  });
  const weaponValues = calc.weaponValues || [];
  const passiveValues = calc.passiveValues || [];
  const mean = values => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0);
  const passiveFloor = passiveValues.length ? Math.min(...passiveValues) : 0;
  const withoutCritMin = mean([...weaponValues, ...passiveValues.map(() => passiveFloor)]);
  const withoutCritMax = Number(block.quality) || calc.average || 0;
  const pct = value => Math.round(Number(value) * 10) / 10;
  const rank = value => battleEmoji.rankEmoji(value);
  return [
    `Tanpa crit/sac: Min: **${rank(withoutCritMin)} ${pct(withoutCritMin)}%** ⁞ Max: **${rank(withoutCritMax)} ${pct(withoutCritMax)}%**`,
    `Crit/Sacrifice: Min: **${rank(calc.passiveMin)} ${pct(calc.passiveMin)}%** ⁞ Max: **${rank(calc.maxQuality)} ${pct(calc.maxQuality)}%**`,
  ].join('\n');
}

function buildPanelEmbed(card, mode) {
  const current = card.current;
  const next = card.new;
  const qualityDelta = deltaEmoji(next.quality, current.quality);
  const color = qualityDelta === UP ? 0x57F287 : qualityDelta === DOWN ? 0xED4245 : 0xFEE75C;
  const weapon = battleData.findWeapon(current.name);
  const currentClass = classifyEntries(current, weapon);
  const nextClass = classifyEntries(next, weapon);
  // Ikuti panel "Stat reroll" (format yang dianggap benar): default selalu Stat,
  // mode passive hanya bila diminta eksplisit.
  const isStat = mode !== 'passive';
  const titleKind = isStat ? 'Stat' : 'Passive';
  const weaponEmoji = current.emoji || (weapon ? battleEmoji.weaponEmoji(weapon.id, current.quality) : '');
  const currentRank = Number.isFinite(current.quality) ? battleEmoji.rankEmoji(current.quality) : '';
  const nextRank = Number.isFinite(next.quality) ? battleEmoji.rankEmoji(next.quality) : '';
  const totalShards = (Number(card.shards) || 0) * (Number(card.attempts) || 1);
  const embed = new EmbedBuilder()
    .setTitle(`**${titleKind} reroll**｜${weaponEmoji} ${current.name || 'Weapon'} (\`${current.id || '?'}\`)`)
    .setColor(color)
    .setDescription(`**Shards spent:** ${totalShards}${card.shardEmoji ? ' ' + card.shardEmoji : ''}`);
  if (isStat) {
    const separator = '> ⋯⋯⋯⋯⋯⋯⋯⋯⋯⋯⋯⋯⋯';
    const currentLines = [breakdownLines(current, weapon), separator, passiveBreakdownLines(currentClass.passives)].filter(Boolean).join('\n');
    const nextLines = [breakdownLines(next, weapon, current), separator, passiveBreakdownLines(nextClass.passives, currentClass.passives)].filter(Boolean).join('\n');
    embed.addFields(
      { name: `**Current:** ${currentRank} ${current.quality ?? '?'}% max`, value: currentLines, inline: true },
      { name: `**New:** ${nextRank} ${next.quality ?? '?'}% max`, value: nextLines, inline: true },
    );
  } else {
    embed.addFields(
      { name: 'Quality ranges', value: qualityRangeLines(current), inline: false },
      { name: 'Breakdown', value: breakdownLines(current, weapon), inline: false },
      { name: '**Current passive**', value: passiveBreakdownLines(currentClass.passives), inline: true },
      { name: '**New passive**', value: passiveBreakdownLines(nextClass.passives, currentClass.passives), inline: true },
    );
  }
  return embed;
}

async function handleMessage(message) {
  pruneModes();
  const command = parseRerollCommand(message?.content);
  if (command && !message.author?.bot) {
    rerollModes.set(modeKey(message, command.id), { mode: command.mode, at: Date.now() });
    return false;
  }
  if (!isRerollCard(message)) return false;
  try {
    const already = message.reactions?.cache?.some?.(reaction =>
      (reaction.emoji?.name === REROLL_EMOJI || String(reaction.emoji) === REROLL_EMOJI) && reaction.me);
    if (!already) await message.react(REROLL_EMOJI).catch(() => {});
  } catch { /* reaksi opsional */ }
  return true;
}

async function handleReaction(reaction, user) {
  try {
    if (user?.bot) return false;
    const emoji = reaction.emoji?.name || String(reaction.emoji);
    if (emoji !== REROLL_EMOJI) return false;
    let message = reaction.message;
    if (message?.partial) message = await message.fetch().catch(() => null);
    const card = parseRerollCard(message);
    if (!card) return false;
    const tokens = [...new Set([
      ...[...componentTexts(message.components).join('\n').matchAll(/<a?:\w+:\d+>/g)].map(match => match[0]),
      ...componentEmojiTokens(message.components),
    ])];
    await animalDex.mirrorEmojiTokens(tokens).catch(() => {});
    resolveCardEmojis(card);
    const mode = rerollModes.get(modeKey(message, card.current.id))?.mode;
    const key = keyOf(message);
    const existing = panels.get(key);
    const payload = { embeds: [buildPanelEmbed(card, mode)], allowedMentions: { repliedUser: false } };
    if (existing?.messageId) {
      const panel = await message.channel?.messages?.fetch?.(existing.messageId).catch(() => null);
      if (panel?.edit) {
        await panel.edit(payload);
        return true;
      }
    }
    const panel = await message.reply(payload).catch(() => null);
    if (panel?.id) panels.set(key, { channelId: message.channelId, messageId: panel.id });
    return true;
  } catch {
    return false;
  }
}

async function handleUpdate(message) {
  try {
    if (!isRerollCard(message)) return false;
    const key = keyOf(message);
    const existing = panels.get(key);
    if (!existing?.messageId) return false;
    const card = parseRerollCard(message);
    if (!card) return false;
    const tokens = [...new Set([
      ...[...componentTexts(message.components).join('\n').matchAll(/<a?:\w+:\d+>/g)].map(match => match[0]),
      ...componentEmojiTokens(message.components),
    ])];
    await animalDex.mirrorEmojiTokens(tokens).catch(() => {});
    resolveCardEmojis(card);
    const mode = rerollModes.get(modeKey(message, card.current.id))?.mode;
    const panel = await message.channel?.messages?.fetch?.(existing.messageId).catch(() => null);
    if (!panel?.edit) return false;
    await panel.edit({ embeds: [buildPanelEmbed(card, mode)], allowedMentions: { repliedUser: false } });
    return true;
  } catch {
    return false;
  }
}

module.exports = {
  LUCY_BOT_ID, REROLL_EMOJI, UP, DOWN, EQUAL, panels, rerollModes, parseRerollCommand, modeKey,
  isRerollCard, parseRerollCard, parseBlock, buildPanelEmbed,
  deltaEmoji, passivePercentile, passiveRank, componentTexts, componentCustomIds, nestedComponents, resolveEmoji, resolveCardEmojis,
  findButtonEmoji, componentEmojiTokens, classifyEntries, statLine, buffLabelEmoji,
  statRange, rangeText, valuePercentile, breakdownLines, passiveLines, passiveBreakdownLines, qualityRangeLines,
  handleMessage, handleReaction, handleUpdate,
};
