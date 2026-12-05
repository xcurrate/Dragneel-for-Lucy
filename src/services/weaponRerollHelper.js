// Helper reroll weapon Lucy: reaksi 📊 pada kartu reroll, lalu panel ringkasan
// current vs new (quality/passive) yang ikut ter-update setiap kartu diedit.
const { EmbedBuilder } = require('discord.js');
const passivesData = require('../data/owoPassives');
const owo = require('../data/owoBattle');
const battleEmoji = require('./battleEmoji');
const animalDex = require('./animalDex');
const dexStore = require('../utils/animalDexStorage');

const LUCY_BOT_ID = process.env.LUCY_BOT_ID || '1438615298012872817';
const REROLL_EMOJI = '📊';
const UP = '<:up:1578887891201958068>';
const DOWN = '<:down:1578887648246894622>';
const EQUAL = '<:equal:1578887452343406633>';

// `${guildId}:${channelId}:${cardId}` -> { channelId, messageId }
const panels = new Map();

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
  if (!/\*\*\[CURRENT\]\*\*/.test(joined) || !/\*\*\[NEW\]\*\*/.test(joined)) return false;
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
  const emojiMatch = /<(a?):(\w+):(\d+)>\s*\*\*\[(?:CURRENT|NEW)\]\*\*/.exec(text);
  const emoji = emojiMatch ? `<${emojiMatch[1] ? 'a' : ''}:${emojiMatch[2]}:${emojiMatch[3]}>` : null;
  const name = (/\*\*\[(?:CURRENT|NEW)\]\*\*\s*(.+?)(?:\s*\||\s*\n)\s*\*\*ID:\*\*/.exec(text) || [])[1]?.trim() || null;
  const id = (/\*\*ID:\*\*\s*`([^`]+)`/.exec(text) || [])[1] || null;
  const quality = firstNumber(text, [
    /\*\*Kualitas:\*\*\s*(?:<a?:\w+:\d+>\s*)?(\d+(?:\.\d+)?)\s*%/,
    /\*\*Quality:\*\*\s*(?:<a?:\w+:\d+>\s*)?(\d+(?:\.\d+)?)\s*%/,
  ]);
  const wear = (/\*\*Kerusakan:\*\*\s*`([^`]+)`/.exec(text) || /\*\*Wear:\*\*\s*`([^`]+)`/.exec(text) || [])[1] || null;
  const cost = firstNumber(text, [/\*\*Biaya WP:\*\*\s*(\d+)/, /\*\*Weapon Cost:\*\*\s*(\d+)/]);
  const descriptionMatch = /\*\*Deskripsi:\*\*\s*([\s\S]+?)(?:\n\s*\n|$)/.exec(text)
    || /\*\*Description\*\*\s*([\s\S]+?)(?:\n\s*\n|$)/.exec(text);
  const description = descriptionMatch ? descriptionMatch[1].replace(/\s+/g, ' ').trim() : null;
  const descriptionValue = description ? firstNumber(description, [/\*\*([\d.]+)%\*\*/, /\*\*([\d.]+)\*\*\s*%/]) : null;
  const passives = [];
  for (const line of String(text || '').split('\n')) {
    const match = /<(a?):(\w+):(\d+)>\s*\*\*([^*]+)\*\*\s*-\s*([\s\S]*)/.exec(line);
    if (!match) continue;
    const value = firstNumber(match[5], [/\*\*([\d.]+)%\*\*/, /\*\*([\d.]+)\*\*\s*%/]);
    passives.push({
      emoji: `<${match[1] ? 'a' : ''}:${match[2]}:${match[3]}>`,
      name: match[4].trim(),
      value,
    });
  }
  return { emoji, name, id, quality, wear, cost, description, descriptionValue, passives };
}

function parseRerollCard(message) {
  if (!isRerollCard(message)) return null;
  const texts = componentTexts(message.components);
  const joined = texts.join('\n');
  const currentText = texts.find(text => /\*\*\[CURRENT\]\*\*/.test(text));
  const newText = texts.find(text => /\*\*\[NEW\]\*\*/.test(text));
  if (!currentText || !newText) return null;
  return {
    shardEmoji: findButtonEmoji(message.components, 'rr_shards'),
    shards: firstNumber(joined, [/(\d+)\s+Weapon Shards/i]),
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
  const [a, b] = def.qualityList[0];
  const lo = Math.min(Number(a), Number(b));
  const hi = Math.max(Number(a), Number(b));
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi === lo) return null;
  return Math.max(0, Math.min(100, ((value - lo) / (hi - lo)) * 100));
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
    const suffix = percentile == null ? '' : ` (${Math.round(percentile)}%)`;
    return `${passive.emoji} **${passive.name}** — **${passive.value ?? '?'}%**${suffix}`;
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
  return range ? `${range[0]}–${range[1]}` : '?';
}

function valuePercentile(value, range) {
  if (!Number.isFinite(value) || !range) return null;
  const [start, end] = range;
  if (end === start) return 100;
  return Math.max(0, Math.min(100, ((value - start) / (end - start)) * 100));
}

function breakdownLines(block, weapon) {
  const lines = [];
  const abilityRange = statRange(weapon);
  const statKey = weapon?.ability?.stat;
  const statLabel = statKey ? String(statKey).toUpperCase() : 'Ability';
  const statIcon = statKey ? battleEmoji.statIcon(statKey) : '';
  if (block.descriptionValue != null) {
    const percentile = valuePercentile(block.descriptionValue, abilityRange);
    lines.push(`${statIcon} **${statLabel}:** ${block.descriptionValue}% (range ${rangeText(abilityRange)}${percentile != null ? ` → ${Math.round(percentile)}%` : ''})`);
  }
  if (block.cost != null && weapon?.manaRange) {
    const manaRange = statRange({ qualityList: [weapon.manaRange] });
    const percentile = valuePercentile(block.cost, manaRange);
    lines.push(`${battleEmoji.statIcon('wp')} **WP:** ${block.cost} (range ${rangeText(manaRange)}${percentile != null ? ` → ${Math.round(percentile)}%` : ''})`);
  }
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

function passiveBreakdownLines(list = [], compareList = []) {
  return list.map((passive, index) => {
    const range = statRange(passivesData.get(passive.name));
    const percentile = valuePercentile(passive.value, range);
    const previous = compareList[index];
    let delta = '';
    if (previous) {
      const previousRange = statRange(passivesData.get(previous.name));
      const previousPercentile = valuePercentile(previous.value, previousRange);
      delta = deltaEmoji(
        percentile != null ? percentile : passive.value,
        previousPercentile != null ? previousPercentile : previous.value,
      );
    }
    const prefix = delta ? delta + ' ' : '';
    return `${prefix}${passive.emoji} **${passive.name}:** ${passive.value ?? '?'}% (range ${rangeText(range)}${percentile != null ? ` → ${Math.round(percentile)}%` : ''})`;
  }).join('\n') || '-';
}

function buildPanelEmbed(card) {
  const current = card.current;
  const next = card.new;
  const qualityDelta = deltaEmoji(next.quality, current.quality);
  const color = qualityDelta === UP ? 0x57F287 : qualityDelta === DOWN ? 0xED4245 : 0xFEE75C;
  const weapon = owo.findWeapon(current.name);
  const weaponEmoji = current.emoji || (weapon ? battleEmoji.weaponEmoji(weapon.id, current.quality) : '');
  const currentRank = Number.isFinite(current.quality) ? battleEmoji.rankEmoji(current.quality) : '';
  const nextRank = Number.isFinite(next.quality) ? battleEmoji.rankEmoji(next.quality) : '';
  return new EmbedBuilder()
    .setTitle(`**Weapon Reroll**｜${weaponEmoji} ${current.name || 'Weapon'} (\`${current.id || '?'}\`)`)
    .setColor(color)
    .setDescription([
      `**Weapon Shards terpakai:** ${card.shards ?? '?'}${card.shardEmoji ? ' ' + card.shardEmoji : ''}`,
      `**Reroll:** Perubahan ${card.changes ?? '?'} • Percobaan ${card.attempts ?? '?'}`,
    ].join('\n'))
    .addFields(
      { name: 'Quality', value: `${qualityDelta} ${currentRank} **${current.quality ?? '?'}%** → ${nextRank} **${next.quality ?? '?'}%**`, inline: true },
      { name: 'Breakdown', value: breakdownLines(next, weapon), inline: false },
      { name: 'Current passive', value: passiveBreakdownLines(current.passives), inline: false },
      { name: 'New passive', value: passiveBreakdownLines(next.passives, current.passives), inline: false },
    )
    .setFooter({ text: `Weapon ID ${current.id || '?'} • ${current.wear || ''}`.trim() });
}

async function handleMessage(message) {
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
    const key = keyOf(message);
    const existing = panels.get(key);
    const payload = { embeds: [buildPanelEmbed(card)], allowedMentions: { repliedUser: false } };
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
    const panel = await message.channel?.messages?.fetch?.(existing.messageId).catch(() => null);
    if (!panel?.edit) return false;
    await panel.edit({ embeds: [buildPanelEmbed(card)], allowedMentions: { repliedUser: false } });
    return true;
  } catch {
    return false;
  }
}

module.exports = {
  LUCY_BOT_ID, REROLL_EMOJI, UP, DOWN, EQUAL, panels,
  isRerollCard, parseRerollCard, parseBlock, buildPanelEmbed,
  deltaEmoji, passivePercentile, componentTexts, componentCustomIds, nestedComponents, resolveEmoji, resolveCardEmojis,
  findButtonEmoji, componentEmojiTokens,
  statRange, rangeText, valuePercentile, breakdownLines, passiveBreakdownLines,
  handleMessage, handleReaction, handleUpdate,
};
