// Memory Sequence — hafalkan urutan buah/hewan, lalu ulangi dengan tombol.
//
// Solo: naik level (urutan makin panjang); salah/timeout selesai.
// Race: semua pemain di channel; siapa cepat mengulang benar dapat poin;
// pertama mencapai RACE_TARGET menang.
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, MessageFlags, PermissionFlagsBits, SeparatorBuilder, TextDisplayBuilder } = require('discord.js');
const { commandHelpEmbed } = require('../ui/commandHelp');
const { getGuildSettings, DEFAULT_PREFIX, matchPrefix } = require('../utils/storage');
const scores = require('../utils/sequenceStorage');
const { appEmoji } = require('./appEmoji');

const TROPHY = appEmoji.emoji('ui_trophy', '🏆');
const DIGITS = ['0️⃣', '1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣'];
const FRUITS = ['🍎', '🍌', '🍇', '🍉', '🍓', '🍒', '🍑', '🥝', '🍍', '🥥'];
const ANIMALS = ['🐶', '🐱', '🐼', '🦊', '🐸', '🐵', '🐷', '🐰', '🐯', '🦁'];
function itemsForLevel(level) {
  const value = Number(level) || 1;
  if (value <= 3) return DIGITS;
  if (value <= 6) return FRUITS;
  if (value <= 9) return ANIMALS;
  return [...FRUITS, ...ANIMALS];
}
const BUTTON_PREFIX = 'seq';
const START_LENGTH = 3;
const MAX_LENGTH = 20;
const MAX_LEVEL = MAX_LENGTH - START_LENGTH + 1;
const RACE_TARGET = 3;
const DEFAULT_MEMORIZE_MS = 5000;
const DEFAULT_ANSWER_MS = 20000;
let memorizeMs = DEFAULT_MEMORIZE_MS;
let answerMs = DEFAULT_ANSWER_MS;
function setTimers({ memorize, answer } = {}) {
  if (memorize != null) memorizeMs = Math.max(0, Number(memorize) || 0);
  if (answer != null) answerMs = Math.max(0, Number(answer) || 0);
}
const sessions = new Map();

function sessionKey(guildId, channelId, userId, mode) {
  return mode === 'race' ? `race:${guildId}:${channelId}` : `solo:${guildId}:${channelId}:${userId}`;
}
function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}
function sequenceForLevel(level) {
  const items = itemsForLevel(level);
  const length = Math.min(MAX_LENGTH, START_LENGTH + Math.max(0, Number(level) - 1));
  return Array.from({ length }, () => Math.floor(Math.random() * items.length));
}
function itemEmoji(items, index) { return items?.[index] || '❓'; }
function sequenceText(sequence, items) { return sequence.map(index => itemEmoji(items, index)).join(' '); }
function progressText(session) { return session.input.map(index => itemEmoji(session.items, index)).join(' ') || '—'; }
function isAdmin(message) {
  return Boolean(message.member?.permissions?.has?.(PermissionFlagsBits.ManageGuild));
}
function clearTimers(session) {
  for (const timer of session.timers || []) clearTimeout(timer);
  session.timers = [];
}
function addTimer(session, timer) {
  session.timers.push(timer);
  timer.unref?.();
  return timer;
}

function buildPayload(session, { reveal = false, note = null } = {}) {
  const lines = [];
  lines.push(`## 🧠 Memory Sequence — Level ${session.level}`);
  if (session.phase === 'memorize') {
    lines.push('**Hafalkan urutan:**');
    lines.push(sequenceText(session.sequence, session.items));
    lines.push('', '-# Objek disembunyikan sebentar lagi…');
  } else if (session.phase === 'answer') {
    lines.push(`**Ulangi urutan:** ${progressText(session)}`);
    lines.push('', '-# Tekan tombol sesuai urutan.');
  } else {
    lines.push(reveal ? `**Urutan yang benar:** ${sequenceText(session.sequence, session.items)}` : 'Sesi selesai.');
  }
  if (note) lines.push('', note);
  if (session.mode === 'race' && session.players) {
    const standings = [...session.players.values()]
      .sort((a, b) => b.points - a.points)
      .map(player => `**${player.points}** — ${player.name}`)
      .join('\n');
    if (standings) lines.push('', '### Poin race', standings);
  }
  lines.push('', `-# ${session.mode === 'race' ? `Race • target ${RACE_TARGET} poin` : 'Solo'} • Level ${session.level}`);

  const container = new ContainerBuilder().setAccentColor(session.phase === 'done' ? 0xED4245 : 0x5865F2);
  container.addTextDisplayComponents(new TextDisplayBuilder().setContent(lines.join('\n').slice(0, 4000)));
  container.addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(1));
  const rowCount = Math.ceil(session.items.length / 5);
  for (let rowIndex = 0; rowIndex < rowCount; rowIndex++) {
    const row = new ActionRowBuilder();
    for (let col = 0; col < 5; col++) {
      const index = rowIndex * 5 + col;
      if (index >= session.items.length) break;
      row.addComponents(new ButtonBuilder()
        .setCustomId(`${BUTTON_PREFIX}:${session.id}:${index}`)
        .setEmoji(session.items[index])
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(session.phase !== 'answer'));
    }
    container.addActionRowComponents(row);
  }
  return { components: [container], flags: MessageFlags.IsComponentsV2 };
}

function resetAnswerTimer(session) {
  if (session.answerTimer) clearTimeout(session.answerTimer);
  session.answerTimer = setTimeout(() => {
    if (session.phase !== 'answer') return;
    if (session.mode === 'solo') endSolo(session, 'timeout');
    else nextRaceRound(session, 'timeout');
  }, answerMs);
  session.answerTimer.unref?.();
  session.timers.push(session.answerTimer);
}

function scheduleMemorize(session) {
  clearTimers(session);
  session.phase = 'memorize';
  addTimer(session, setTimeout(async () => {
    if (session.phase !== 'memorize') return;
    session.phase = 'answer';
    session.input = [];
    await session.message?.edit?.(buildPayload(session)).catch(() => {});
    resetAnswerTimer(session);
  }, memorizeMs));
}

async function startSolo(message) {
  const key = sessionKey(message.guildId, message.channelId, message.author.id, 'solo');
  if (sessions.has(key)) {
    await message.reply({ content: 'Kamu masih punya sesi Memory Sequence aktif di channel ini.', allowedMentions: { parse: [] } }).catch(() => {});
    return true;
  }
  const session = {
    id: newId(), mode: 'solo', guildId: message.guildId, channelId: message.channelId,
    userId: message.author.id, name: message.member?.displayName || message.author.username,
    level: 1, items: itemsForLevel(1), sequence: sequenceForLevel(1), input: [], phase: 'memorize', message: null, timers: [],
  };
  sessions.set(key, session);
  session.message = await message.reply(buildPayload(session)).catch(() => null);
  if (!session.message) { sessions.delete(key); return true; }
  scheduleMemorize(session);
  return true;
}

async function endSolo(session, reason) {
  if (session.phase === 'done') return;
  session.phase = 'done';
  clearTimers(session);
  sessions.delete(sessionKey(session.guildId, session.channelId, session.userId, 'solo'));
  const score = reason === 'win' ? MAX_LEVEL : session.level;
  scores.recordBest({ guildId: session.guildId, userId: session.userId, name: session.name, mode: 'solo', level: score });
  const note = reason === 'win'
    ? `${TROPHY} Selesai! Level **${MAX_LEVEL}** (maksimal).`
    : reason === 'timeout'
      ? `⏰ Waktu habis di Level **${session.level}**. Skor: **${score}**.`
      : `❌ Salah di Level **${session.level}**. Skor: **${score}**.`;
  await session.message?.edit?.(buildPayload(session, { reveal: true, note })).catch(() => {});
}

async function handleSoloButton(i, session, index) {
  if (i.user.id !== session.userId) {
    await i.reply({ content: 'Ini sesi Memory Sequence orang lain.', flags: MessageFlags.Ephemeral }).catch(() => {});
    return;
  }
  if (session.phase !== 'answer') {
    await i.reply({ content: 'Tunggu sampai urutan disembunyikan.', flags: MessageFlags.Ephemeral }).catch(() => {});
    return;
  }
  const expected = session.sequence[session.input.length];
  if (index !== expected) {
    await endSolo(session, 'wrong');
    await i.update(buildPayload(session, { reveal: true, note: `❌ Salah di Level **${session.level}**.` })).catch(() => {});
    return;
  }
  session.input.push(index);
  resetAnswerTimer(session);
  if (session.input.length < session.sequence.length) {
    await i.update(buildPayload(session)).catch(() => {});
    return;
  }
  session.level += 1;
  if (session.level > MAX_LEVEL) {
    await endSolo(session, 'win');
    await i.update(buildPayload(session, { reveal: true, note: `${TROPHY} Level **${MAX_LEVEL}** selesai!` })).catch(() => {});
    return;
  }
  session.items = itemsForLevel(session.level);
  session.sequence = sequenceForLevel(session.level);
  session.input = [];
  session.phase = 'memorize';
  await i.update(buildPayload(session)).catch(() => {});
  scheduleMemorize(session);
}

async function startRace(message) {
  const key = sessionKey(message.guildId, message.channelId, null, 'race');
  if (sessions.has(key)) {
    await message.reply({ content: 'Sudah ada race Memory Sequence aktif di channel ini.', allowedMentions: { parse: [] } }).catch(() => {});
    return true;
  }
  const session = {
    id: newId(), mode: 'race', guildId: message.guildId, channelId: message.channelId,
    ownerId: message.author.id, level: 1, items: itemsForLevel(1), sequence: sequenceForLevel(1), input: [],
    phase: 'memorize', players: new Map(), message: null, timers: [],
  };
  sessions.set(key, session);
  session.message = await message.reply(buildPayload(session)).catch(() => null);
  if (!session.message) { sessions.delete(key); return true; }
  scheduleMemorize(session);
  return true;
}

async function nextRaceRound(session, reason) {
  if (session.phase === 'done') return;
  clearTimers(session);
  session.level += 1;
  session.items = itemsForLevel(session.level);
  session.sequence = sequenceForLevel(session.level);
  session.phase = 'memorize';
  for (const player of session.players.values()) player.progress = 0;
  const note = reason === 'timeout' ? '⏰ Waktu habis — ronde berikutnya.' : null;
  await session.message?.edit?.(buildPayload(session, { note })).catch(() => {});
  scheduleMemorize(session);
}

async function endRace(session, winner) {
  if (session.phase === 'done') return;
  session.phase = 'done';
  clearTimers(session);
  sessions.delete(sessionKey(session.guildId, session.channelId, null, 'race'));
  if (winner) {
    scores.recordBest({ guildId: session.guildId, userId: winner.id, name: winner.name, mode: 'race', level: session.level, win: true });
  }
}

async function handleRaceButton(i, session, index) {
  if (session.phase !== 'answer') {
    await i.reply({ content: 'Tunggu sampai urutan disembunyikan.', flags: MessageFlags.Ephemeral }).catch(() => {});
    return;
  }
  const userId = i.user.id;
  const name = i.member?.displayName || i.user.username;
  if (!session.players.has(userId)) session.players.set(userId, { id: userId, name, progress: 0, points: 0 });
  const player = session.players.get(userId);
  const expected = session.sequence[player.progress];
  if (index !== expected) {
    player.progress = 0;
    await i.update(buildPayload(session, { note: `❌ ${name} salah, ulangi dari awal.` })).catch(() => {});
    return;
  }
  player.progress += 1;
  resetAnswerTimer(session);
  if (player.progress < session.sequence.length) {
    await i.update(buildPayload(session)).catch(() => {});
    return;
  }
  player.points += 1;
  for (const other of session.players.values()) other.progress = 0;
  if (player.points >= RACE_TARGET) {
    await endRace(session, player);
    await i.update(buildPayload(session, { reveal: true, note: `${TROPHY} **${player.name}** menang!` })).catch(() => {});
    return;
  }
  session.level += 1;
  session.items = itemsForLevel(session.level);
  session.sequence = sequenceForLevel(session.level);
  session.phase = 'memorize';
  await i.update(buildPayload(session, { note: `✅ **${player.name}** +1 poin!` })).catch(() => {});
  scheduleMemorize(session);
}

function isSequenceButton(customId) {
  return typeof customId === 'string' && customId.startsWith(BUTTON_PREFIX + ':');
}

async function handleButton(i) {
  try {
    const [, sessionId, indexText] = String(i.customId).split(':');
    const session = [...sessions.values()].find(item => item.id === sessionId);
    if (!session) {
      await i.reply({ content: 'Sesi sudah selesai.', flags: MessageFlags.Ephemeral }).catch(() => {});
      return;
    }
    const index = Number(indexText);
    if (!Number.isInteger(index) || index < 0 || index >= session.items.length) {
      await i.deferUpdate().catch(() => {});
      return;
    }
    if (session.mode === 'solo') await handleSoloButton(i, session, index);
    else await handleRaceButton(i, session, index);
  } catch (error) {
    console.error('[Sequence] button:', error);
  }
}

function helpSections(prefix) {
  return [
    { name: '🧠 Mulai', value: [`\`${prefix} seq\` — solo (level naik terus)`, `\`${prefix} seq race\` — race di channel (${RACE_TARGET} poin)`].join('\n') },
    { name: TROPHY + ' Leaderboard', value: [`\`${prefix} seq lb\` — solo`, `\`${prefix} seq lb race\` — race`].join('\n') },
    { name: '🛑 Stop', value: `\`${prefix} seq stop\` — hentikan sesi` },
    { name: '📜 Alias', value: `\`${prefix}seq\`, \`${prefix} seq\`, \`${prefix} urut\`, \`${prefix}urut\`` },
  ];
}
function helpPayload(prefix) {
  return { embeds: [commandHelpEmbed({ title: '🧠 Memory Sequence — Cara Pakai', description: 'Hafalkan urutan buah/hewan, lalu ulangi dengan tombol.', sections: helpSections(prefix) })] };
}

async function showLeaderboard(message, modeArg, prefix) {
  const mode = modeArg === 'race' ? 'race' : 'solo';
  const rows = scores.leaderboard(message.guildId, mode, 10);
  const embed = new EmbedBuilder()
    .setTitle(`${TROPHY} Memory Sequence — Leaderboard ${mode === 'race' ? 'Race' : 'Solo'}`)
    .setColor(0x5865F2);
  if (!rows.length) {
    embed.setDescription(`Belum ada skor. Mulai dengan \`${prefix} seq${mode === 'race' ? ' race' : ''}\`.`);
  } else {
    embed.setDescription(rows.map((row, index) => `${appEmoji.medal(index + 1) || (index + 1) + '.'} **${row.name || row.user_id}** — ${mode === 'race' ? `${row.wins} menang` : `Level ${row.best_level}`}`).join('\n'));
  }
  await message.reply({ embeds: [embed] }).catch(() => {});
}

async function stopSession(message) {
  const raceKey = sessionKey(message.guildId, message.channelId, null, 'race');
  const soloKey = sessionKey(message.guildId, message.channelId, message.author.id, 'solo');
  const session = sessions.get(raceKey) || sessions.get(soloKey);
  if (!session) {
    await message.reply({ content: 'Tidak ada sesi Memory Sequence di channel ini.', allowedMentions: { parse: [] } }).catch(() => {});
    return;
  }
  const allowed = session.mode === 'solo' ? session.userId === message.author.id : isAdmin(message);
  if (!allowed) {
    await message.reply({ content: 'Hanya pembuat sesi/admin yang bisa menghentikan.', allowedMentions: { parse: [] } }).catch(() => {});
    return;
  }
  session.phase = 'done';
  clearTimers(session);
  sessions.delete(session.mode === 'solo' ? soloKey : raceKey);
  await session.message?.edit?.(buildPayload(session, { reveal: true, note: '🛑 Sesi dihentikan.' })).catch(() => {});
}

async function handleCommand(message) {
  const prefix = getGuildSettings(message.guildId).prefix || DEFAULT_PREFIX;
  const matched = matchPrefix(message.content.trim(), prefix);
  if (matched === null) return false;
  const tokens = matched.trim().split(/\s+/).filter(Boolean);
  const command = (tokens[0] || '').toLowerCase();
  if (!['seq', 'urut', 'urutan', 'sequence'].includes(command)) return false;
  const sub = (tokens[1] || '').toLowerCase();
  if (sub === 'help' || sub === 'bantuan') {
    await message.reply(helpPayload(prefix)).catch(() => {});
    return true;
  }
  if (sub === 'lb' || sub === 'leaderboard' || sub === 'top') {
    await showLeaderboard(message, tokens[2], prefix);
    return true;
  }
  if (sub === 'stop' || sub === 'hentikan') {
    await stopSession(message);
    return true;
  }
  if (sub === 'race') {
    await startRace(message);
    return true;
  }
  await startSolo(message);
  return true;
}

async function handleTypedSequence(message) {
  const session = [...sessions.values()].find(item => item.guildId === message.guildId && item.channelId === message.channelId && item.phase !== 'done');
  if (!session) return false;
  const typed = String(message.content || '').replace(/\s+/g, ' ').trim();
  const sequence = sequenceText(session.sequence, session.items);
  if (!sequence || !typed.includes(sequence)) return false;
  await message.delete?.().catch(() => {});
  await message.reply?.({ content: '🚫 Jangan ketik urutannya — pakai tombol!', flags: MessageFlags.Ephemeral }).catch(() => {});
  return true;
}

async function handleMessage(message) {
  if (!message.guildId || message.author?.bot || !message.content) return false;
  if (await handleCommand(message)) return true;
  return handleTypedSequence(message);
}

module.exports = {
  handleMessage, handleButton, isSequenceButton, handleCommand, handleTypedSequence,
  sessions, sequenceForLevel, itemsForLevel, setTimers, buildPayload, helpSections, helpPayload,
  DIGITS, FRUITS, ANIMALS, BUTTON_PREFIX, START_LENGTH, MAX_LENGTH, MAX_LEVEL, RACE_TARGET,
  DEFAULT_MEMORIZE_MS, DEFAULT_ANSWER_MS,
};
