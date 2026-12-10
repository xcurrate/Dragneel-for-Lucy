// Parser kartu boss Lucy (Guild/Global) yang memuat leaderboard damage.
const store = require('../utils/bossDamageStorage');

const LUCY_BOT_ID = process.env.LUCY_BOT_ID || '1438615298012872817';

function componentTexts(components = [], out = []) {
  for (const raw of components || []) {
    const component = raw?.data && raw.data.type ? raw.data : raw;
    if (!component || typeof component !== 'object') continue;
    if (component.type === 10 && typeof component.content === 'string') out.push(component.content);
    if (Array.isArray(component.components)) componentTexts(component.components, out);
  }
  return out;
}

function dataOf(message) {
  if (typeof message?.toJSON === 'function') {
    try { return message.toJSON(); } catch { /* pakai bentuk mentah */ }
  }
  return message || {};
}

function parseBossCard(message) {
  const data = dataOf(message);
  const authorId = data.author?.id || data.authorId;
  if (authorId !== LUCY_BOT_ID) return null;
  const text = componentTexts(data.components || []).join('\n');
  let kind = null;
  if (/Global Raid Boss/i.test(text)) kind = 'global';
  else if (/Guild Boss/i.test(text)) kind = 'guild';
  if (!kind) return null;

  const entries = [];
  const rowRe = /`(\d+)\s*`\s*`([\d,]+)`\s*\[@?([^\]]+)\]\(https:\/\/discord\.com\/users\/(\d+)\)/g;
  let match;
  while ((match = rowRe.exec(text))) {
    entries.push({
      rank: Number(match[1]),
      damage: Number(match[2].replace(/,/g, '')),
      username: match[3].replace(/\\_/g, '_'),
      userId: match[4],
    });
  }
  if (!entries.length) return null;

  const ended = /Berakhir\s*<t:(\d+)/.exec(text);
  const fighters = /\*\*(\d+)\*\*\s*fighter/i.exec(text) || /(\d+)\s*fighter/i.exec(text);
  const total = /\*\*([\d,]+)\*\*\s*total damage/i.exec(text) || /([\d,]+)\s*total damage/i.exec(text);
  return {
    id: data.id || message?.id || null,
    guildId: data.guildId || message?.guildId || null,
    channelId: data.channelId || message?.channelId || null,
    kind,
    createdAt: Number(data.createdTimestamp) || Number(message?.createdTimestamp) || Date.now(),
    endedAt: ended ? Number(ended[1]) : null,
    fighters: fighters ? Number(fighters[1]) : null,
    totalDamage: total ? Number(total[1].replace(/,/g, '')) : null,
    entries,
  };
}

function captureMessage(message) {
  const boss = parseBossCard(message);
  if (!boss) return null;
  return store.saveBoss(boss);
}

module.exports = { parseBossCard, captureMessage, leaderboard: store.leaderboard, listBosses: store.listBosses };
