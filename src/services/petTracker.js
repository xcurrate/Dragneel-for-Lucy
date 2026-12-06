// Pet Tracker (catchlist) global per user. Alur seperti Lucy/Neon:
// pesan catch ("… caught a **special** <rank emoji> <pet emoji>") dideteksi,
// disimpan (pet + rank + waktu + link), lalu dibalas notifikasi embed.
// Diatribusikan ke user yang memicu hunt (`lucy hunt`/`lh`/dst) di channel itu.
const { EmbedBuilder } = require('discord.js');
const { getGuildSettings } = require('../utils/storage');
const trigger = require('../utils/lucyTrigger');
const storage = require('../utils/petTrackerStorage');
const { normalizeRanks, rankEmoji, speciesInfo } = require('../utils/petRanks');
const animalDex = require('./animalDex');
const dexStore = require('../utils/animalDexStorage');

const LUCY_BOT_ID = process.env.LUCY_BOT_ID || '1438615298012872817';
const PENDING_TTL = 120 * 1000;

// Prefiks nama emoji custom → rank. Urut dari yang terpanjang.
const RANK_PREFIXES = [
  ['cpatreon', 'cpatreon'], ['cp', 'cpatreon'],
  ['patreon', 'patreon'], ['p', 'patreon'],
  ['special', 'special'], ['s', 'special'],
  ['hidden', 'hidden'], ['h', 'hidden'],
  ['distorted', 'distorted'], ['d', 'distorted'],
  ['fabled', 'fabled'], ['f', 'fabled'],
  ['legendary', 'legendary'], ['l', 'legendary'],
  ['mythic', 'mythic'], ['m', 'mythic'],
  ['epic', 'epic'], ['e', 'epic'],
  ['rare', 'rare'], ['r', 'rare'],
  ['uncommon', 'uncommon'], ['u', 'uncommon'],
  ['common', 'common'], ['c', 'common'],
  ['gem', 'gem'], ['g', 'gem'],
];

// Perintah hunt user yang belum menghasilkan pesan hasil, per guild:channel.
const pendingHunts = new Map();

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
    if (typeof embed.title === 'string') out.push(embed.title);
    if (typeof embed.description === 'string') out.push(embed.description);
    for (const field of embed.fields || []) {
      if (typeof field?.name === 'string') out.push(field.name);
      if (typeof field?.value === 'string') out.push(field.value);
    }
  }
  return out;
}

function messageText(message) {
  const data = typeof message?.toJSON === 'function' ? message.toJSON() : message;
  const parts = [];
  if (typeof data?.content === 'string' && data.content) parts.push(data.content);
  parts.push(...componentTexts(data?.components || []));
  parts.push(...embedTexts(data?.embeds || []));
  return parts.join('\n');
}

function prettyName(raw) {
  return String(raw || '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, ch => ch.toUpperCase());
}

function findPrefix(name) {
  const lower = String(name || '').toLowerCase();
  for (const [prefix, rank] of RANK_PREFIXES) {
    if (!lower.startsWith(prefix) || lower.length <= prefix.length) continue;
    // Awalan satu huruf ambigu untuk nama pet baru (mis. "fanny" bukan
    // otomatis fabled). Hanya tebak bila sisa nama sudah dikenal dex.
    if (prefix.length === 1) {
      const suffix = lower.slice(prefix.length);
      if (suffix.length < 3 || !speciesInfo(suffix)) continue;
    }
    // Prefiks "g"/"gem" hanya berlaku bila sisanya memang spesies gem (gpanda).
    if (rank === 'gem') {
      const info = speciesInfo(lower.slice(prefix.length));
      if (!info || info.rank !== 'gem') continue;
    }
    return { prefix, rank };
  }
  return null;
}

function rankFromName(name) {
  // Database dex aktif menang atas tebakan prefiks dan snapshot statis
  // (mis. fanny = cpatreon, bukan fabled; dowan_ha = cpatreon, bukan distorted).
  try {
    const live = dexStore.resolveAnimal(String(name || '').toLowerCase());
    if (live?.rank) return live.rank;
  } catch { /* database belum tersedia saat startup/test */ }
  const info = speciesInfo(name);
  if (info && info.rank) return info.rank;
  return findPrefix(name)?.rank || 'unknown';
}

function stripPrefix(name) {
  const hit = findPrefix(name);
  return prettyName(hit ? String(name).slice(hit.prefix.length) : name);
}

// Ambil daftar pet dari teks setelah "menemukan:" (satu baris).
// Nama tampilan: buang prefiks rank bila memang prefiks rank itu, kecuali
// patreon/cpatreon (huruf awal sudah bagian dari nama, mis. Pbird).
function displayPetName(emojiName, rank, dexName) {
  const name = String(dexName || emojiName);
  if (['patreon', 'cpatreon'].includes(rank)) return prettyName(name);
  const prefixes = RANK_PREFIXES.filter(([, r]) => r === rank).map(([p]) => p);
  const lower = name.toLowerCase();
  for (const prefix of prefixes) {
    if (prefix.length === 1 && (lower.length - prefix.length < 3 || !speciesInfo(lower.slice(prefix.length)))) continue;
    if (lower.startsWith(prefix) && lower.length > prefix.length) {
      return prettyName(name.slice(prefix.length));
    }
  }
  return prettyName(name);
}

function parseFoundList(listText) {
  const finds = [];
  const re = /<a?:(\w+):(\d+)>|:([a-z0-9_+-]+):/gi;
  let match;
  while ((match = re.exec(String(listText || '')))) {
    if (match[1] && match[2]) {
      // Lewati emoji gem (fgem1, lgem2, cgem3, gem) — itu item, bukan pet.
      if (/^(?:[curemlf]gem\d*|gem)$/i.test(match[1])) continue;
      const info = speciesInfo(match[1]);
      const rank = info ? info.rank : rankFromName(match[1]);
      finds.push({
        slot: finds.length,
        petKey: match[2],
        petName: info ? displayPetName(match[1], rank, info.name) : stripPrefix(match[1]),
        emoji: match[0],
        rank,
      });
    } else if (match[3]) {
      const shortcode = match[3].toLowerCase();
      const species = speciesInfo(shortcode);
      finds.push({
        slot: finds.length,
        petKey: shortcode,
        petName: species ? species.name : prettyName(shortcode),
        emoji: ':' + shortcode + ':',
        rank: species ? species.rank : 'normal',
      });
    }
  }
  return finds;
}

function parseFinds(message) {
  const text = messageText(message);
  // Pesan crate juga memakai "dan menemukan:"; itu isi senjata, bukan pet hunt.
  if (/crate/i.test(text)) return null;
  const match = /(?:kamu\s+)?menemukan\s*:\s*([^\n]+)/i.exec(text);
  if (!match) return null;
  const finds = parseFoundList(match[1]);
  return finds.length ? finds : null;
}

// Pesan catch tunggal. Format Lucy: "… dan menangkap <pet>!". Format Lucy:
// "… and caught a **special** <rank emoji> <pet emoji>!". Klausa "menangkap/
// caught" didahulukan supaya pet yang DIKORBANKAN ("menghabiskan …") tidak
// terbaca sebagai hasil tangkapan.
function parseCatch(message) {
  const text = messageText(message);
  const clause = /(?:dan\s+)?(?:menangkap|caught)\s+(.+?)(?:!|\n|$)/i.exec(text);
  if (clause) {
    const source = clause[1];
    const bold = /\*\*([a-z]+)\*\*/i.exec(source);
    const emojis = [...source.matchAll(/<a?:(\w+):(\d+)>/g)];
    if (emojis.length) {
      const pet = emojis[emojis.length - 1];
      const rank = (bold && normalizeRanks([bold[1]])[0]) || rankFromName(pet[1]);
      if (rank && rank !== 'unknown') {
        return {
          slot: 0, petKey: pet[2], petName: pet[1], emoji: pet[0], rank,
          rankEmoji: emojis.length >= 2 ? emojis[0][0] : null,
        };
      }
    }
  }
  // Fallback format lama: `**rank** <rank emoji> <pet emoji>`.
  const match = /\*\*([a-z]+)\*\*\s*((?:<a?:\w+:\d+>\s*){1,2})/i.exec(text);
  if (!match) return null;
  const rank = normalizeRanks([match[1]])[0];
  if (!rank) return null;
  const emojis = [...match[2].matchAll(/<a?:(\w+):(\d+)>/g)];
  if (!emojis.length) return null;
  const pet = emojis[emojis.length - 1];
  return {
    slot: 0, petKey: pet[2], petName: pet[1], emoji: pet[0], rank,
    rankEmoji: emojis.length >= 2 ? emojis[0][0] : null,
  };
}

// Token hasil mirror bila ada; selain itu pakai token asli.
function resolveToken(token) {
  const id = /:(\d+)>/.exec(token || '')?.[1];
  if (!id) return token;
  try { return dexStore.getEmojiToken(id) || token; } catch { return token; }
}

function usernameFrom(text) {
  const match = /\*\*\s*[^*|]*\|\s*([^*]+?)\s*\*\*/.exec(String(text || ''));
  return match ? match[1].trim() : '';
}

function resolveMember(guild, name) {
  const lower = String(name || '').toLowerCase();
  const cache = guild?.members?.cache;
  if (!lower || !cache || typeof cache.find !== 'function') return null;
  return cache.find(member =>
    member.user?.username?.toLowerCase() === lower ||
    member.displayName?.toLowerCase() === lower ||
    member.nickname?.toLowerCase() === lower) || null;
}

// Cache guild sering hanya berisi member online. Kalau nama header tidak ada
// di cache, coba fetch berdasarkan nama (butuh intent GUILD_MEMBERS).
async function resolveMemberAsync(guild, name) {
  const cached = resolveMember(guild, name);
  if (cached) return cached;
  const query = String(name || '').trim();
  if (!query || typeof guild?.members?.fetch !== 'function') return null;
  try {
    const result = await guild.members.fetch({ query, limit: 1 });
    const member = result?.first?.() || (result?.values ? [...result.values()][0] : null);
    return member || null;
  } catch { return null; }
}

function pendingKey(guildId, channelId) {
  return String(guildId) + ':' + String(channelId);
}

function prunePending(now = Date.now()) {
  for (const [key, entry] of pendingHunts) {
    if (now - entry.at > PENDING_TTL) pendingHunts.delete(key);
  }
}

async function attributeEntry(message) {
  // Nama hunter di header hunt paling akurat; pakai bila member bisa di-resolve.
  const name = usernameFrom(messageText(message));
  const member = await resolveMemberAsync(message.guild, name);
  if (member) {
    return { userId: member.id, name: member.displayName || member.user?.username || name, messageId: null, source: 'member' };
  }
  const key = pendingKey(message.guildId, message.channelId);
  const entry = pendingHunts.get(key);
  if (entry && Date.now() - entry.at <= PENDING_TTL) return { ...entry, source: 'pending' };
  if (message.reference?.messageId) {
    try {
      const ref = await message.channel.messages.fetch(message.reference.messageId);
      if (ref?.author && !ref.author.bot) {
        return { userId: ref.author.id, name: ref.member?.displayName || ref.author.username || '', messageId: ref.id, source: 'reference' };
      }
    } catch { /* reference tidak bisa diambil */ }
  }
  return null;
}

async function handleMessage(message) {
  if (!message || !message.guildId) return false;
  prunePending();
  if (!message.author?.bot) {
    const settings = getGuildSettings(message.guildId);
    if (trigger.matchAction(message.content || '', settings.lucyReminder?.lucyPrefixes) === 'hunt') {
      const key = pendingKey(message.guildId, message.channelId);
      pendingHunts.set(key, {
        userId: message.author.id,
        name: message.member?.displayName || message.author.username || '',
        messageId: message.id,
        at: Date.now(),
      });
      if (process.env.PETTRACK_DEBUG) console.log('[PetTracker] pending hunt ' + key + ' -> ' + message.author.id);
    }
    return false;
  }
  if (message.author?.id !== LUCY_BOT_ID) return false;
  const caught = parseCatch(message);
  const finds = caught ? [caught] : parseFinds(message);
  if (!finds || !finds.length) return false;
  // "with gems" = hunt memakai gem (baris "hunt diperkuat oleh …").
  const withGems = /diperkuat oleh/i.test(messageText(message));
  if (caught) {
    const tokens = [caught.emoji, caught.rankEmoji].filter(Boolean);
    await animalDex.mirrorEmojiTokens(tokens).catch(() => {});
    caught.emoji = resolveToken(caught.emoji);
    if (caught.rankEmoji) caught.rankEmoji = resolveToken(caught.rankEmoji);
  }
  const hunterName = usernameFrom(messageText(message));
  const entry = await attributeEntry(message);
  pendingHunts.delete(pendingKey(message.guildId, message.channelId));
  if (!entry) {
    console.warn('[PetTracker] catch tanpa user; pesan ' + (message.id || '?') + ' hunter=' + hunterName);
    return false;
  }
  if (process.env.PETTRACK_DEBUG) console.log('[PetTracker] attributed via ' + entry.source + ' -> ' + entry.userId);
  // Default NONAKTIF: hanya merekam setelah user mengatur rank yang di-track.
  const config = storage.getConfig(entry.userId);
  if (!config.enabled || !config.ranks.length) return false;
  const tracked = finds.filter(find => config.ranks.includes(find.rank));
  if (!tracked.length) {
    // Log hanya bila ada pet custom (special/patreon/dll) agar tidak spam.
    if (finds.some(find => String(find.emoji).startsWith('<'))) {
      console.log('[PetTracker] no match msg=' + message.id + ' user=' + entry.userId
        + ' found=' + [...new Set(finds.map(find => find.rank))].join(',')
        + ' tracked=' + config.ranks.join(','));
    }
    return false;
  }
  storage.recordFinds({
    userId: entry.userId,
    guildId: message.guildId,
    channelId: message.channelId,
    messageId: message.id,
    foundAt: Number(message.createdTimestamp) || Date.now(),
    withGems,
    finds: tracked,
  });
  if (caught) await notifyCatch(message, entry, caught).catch(() => {});
  else await notifyHunt(message, entry, tracked).catch(() => {});
  return true;
}

function lookupAnimal(name) {
  try {
    const key = animalDex.normalizeName(name);
    return key ? dexStore.getAnimal(key) : null;
  } catch {
    return null;
  }
}

async function notifyCatch(message, entry, find) {
  const settings = getGuildSettings(message.guildId);
  const prefix = settings.prefix || 'd';
  const rankToken = find.rankEmoji || rankEmoji(find.rank);
  const embed = new EmbedBuilder()
    .setAuthor({ name: `${entry.name || 'User'}, you found a ${find.rank}!` })
    .setTitle(`${rankToken} ${find.emoji} **${find.petName}**`.trim())
    .setColor(0x51b6e8)
    .setFooter({ text: `Use \`${prefix} pettrack list\` to see your catchlist.` });
  const animal = lookupAnimal(find.petName);
  if (animal) {
    const top = ['hp', 'attack', 'protection']
      .map(key => `${animalDex.STAT_ICONS[key]} \`${animal[key] ?? '?'}\``).join(' ');
    const bottom = ['wisdom', 'magic', 'mr']
      .map(key => `${animalDex.STAT_ICONS[key]} \`${animal[key] ?? '?'}\``).join(' ');
    embed.addFields({ name: 'Stats', value: `${top}\n${bottom}`, inline: true });
  }
  const config = storage.getConfig(entry.userId);
  const ping = config.pingMode === 'tag';
  await message.reply({
    content: ping ? `<@${entry.userId}>` : '',
    embeds: [embed],
    allowedMentions: ping ? { users: [entry.userId] } : { parse: [] },
  });
}

// Notifikasi untuk hasil hunt list: ringkas pet yang di-track (beserta jumlah).
async function notifyHunt(message, entry, tracked) {
  const settings = getGuildSettings(message.guildId);
  const prefix = settings.prefix || 'd';
  const specialTokens = storage.rankEmojiMap();
  const groups = new Map();
  for (const find of tracked) {
    const key = find.rank + '|' + find.petName;
    const item = groups.get(key) || { ...find, count: 0 };
    item.count += 1;
    groups.set(key, item);
  }
  const lines = [...groups.values()].map(item => {
    const rankToken = item.rankEmoji || rankEmoji(item.rank, specialTokens);
    return `${rankToken} ${item.emoji} **${item.petName}**${item.count > 1 ? ' ×' + item.count : ''}`;
  });
  const embed = new EmbedBuilder()
    .setAuthor({ name: `${entry.name || 'User'}, kamu menemukan ${tracked.length} pet yang di-track!` })
    .setDescription(lines.join('\n'))
    .setColor(0x51b6e8)
    .setFooter({ text: `Use \`${prefix} pettrack list\` to see your catchlist.` });
  const config = storage.getConfig(entry.userId);
  const ping = config.pingMode === 'tag';
  await message.reply({
    content: ping ? `<@${entry.userId}>` : '',
    embeds: [embed],
    allowedMentions: ping ? { users: [entry.userId] } : { parse: [] },
  });
}

module.exports = {
  LUCY_BOT_ID, PENDING_TTL, pendingHunts,
  parseFinds, parseFoundList, parseCatch, rankFromName, stripPrefix, prettyName, displayPetName, usernameFrom,
  resolveMember, resolveMemberAsync, attributeEntry, lookupAnimal, notifyCatch, notifyHunt, handleMessage,
};
