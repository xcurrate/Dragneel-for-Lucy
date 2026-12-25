const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const snipe = require('../src/commands/mentionSnipe');

const AUTHOR = '111111111111111111';
const TAGGER = '222222222222222222';
const CHANNEL = '333333333333333333';

function makeMessage(id, authorId, content, mentioned = [], createdTimestamp = 0) {
  return {
    id,
    content,
    createdTimestamp,
    channelId: CHANNEL,
    author: { id: authorId },
    mentions: { users: new Map(mentioned.map(userId => [userId, { id: userId }])) },
  };
}

function fakeChannel({ pages = [], permissions = true } = {}) {
  const queries = [];
  let index = 0;
  return {
    id: CHANNEL,
    name: 'umum',
    queries,
    isTextBased: () => true,
    permissionsFor: () => ({ has: () => permissions }),
    messages: {
      fetch: async query => {
        queries.push(query);
        const page = pages[index++] || [];
        return new Map(page.map(item => [item.id, item]));
      },
    },
  };
}

function fakeMessage({ channel, userId = AUTHOR, client = {} } = {}) {
  const sent = [];
  return {
    sent,
    guildId: 'g1',
    author: { id: userId, bot: false },
    channel: channel || fakeChannel(),
    client: {
      user: { id: 'bot' },
      users: { cache: new Map(), fetch: async () => null },
      channels: { cache: new Map(), fetch: async () => null },
      ...client,
    },
    reply: payload => { sent.push(payload); return payload; },
  };
}

describe('parseArgs', () => {
  test('mengenali user, channel, dan batas pemindaian', () => {
    assert.deepEqual(snipe.parseArgs([]), { userId: '', channelArg: '', maxScan: snipe.DEFAULT_SCAN });
    assert.deepEqual(snipe.parseArgs([`<@${TAGGER}>`]), { userId: TAGGER, channelArg: '', maxScan: snipe.DEFAULT_SCAN });
    assert.deepEqual(snipe.parseArgs([`<@!${TAGGER}>`]), { userId: TAGGER, channelArg: '', maxScan: snipe.DEFAULT_SCAN });
    assert.deepEqual(snipe.parseArgs([TAGGER]), { userId: TAGGER, channelArg: '', maxScan: snipe.DEFAULT_SCAN });
    assert.deepEqual(snipe.parseArgs([`<#${CHANNEL}>`]), { userId: '', channelArg: CHANNEL, maxScan: snipe.DEFAULT_SCAN });
    assert.deepEqual(snipe.parseArgs(['#umum', TAGGER]), { userId: TAGGER, channelArg: '#umum', maxScan: snipe.DEFAULT_SCAN });
    assert.deepEqual(snipe.parseArgs(['--limit', '200']), { userId: '', channelArg: '', maxScan: 200 });
    assert.deepEqual(snipe.parseArgs(['-n', '5000']), { userId: '', channelArg: '', maxScan: snipe.MAX_SCAN });
    assert.deepEqual(snipe.parseArgs(['--limit', '5']), { userId: '', channelArg: '', maxScan: snipe.PAGE_SIZE });
  });
});

describe('findLastMention', () => {
  test('mengambil mention terbaru dan menghitung totalnya', async () => {
    const channel = fakeChannel({
      pages: [[
        makeMessage('4', TAGGER, 'halo', [], 400),
        makeMessage('3', TAGGER, `hai <@${AUTHOR}>`, [AUTHOR], 300),
        makeMessage('2', TAGGER, `<@${AUTHOR}> lagi`, [AUTHOR], 200),
      ]],
    });
    const result = await snipe.findLastMention({ channel, targetId: AUTHOR });
    assert.equal(result.message.id, '3');
    assert.equal(result.position, 2);
    assert.equal(result.matches, 2);
    assert.equal(result.scanned, 3);
  });

  test('memindai halaman berikutnya kalau belum ketemu', async () => {
    const firstPage = Array.from({ length: 100 }, (_, index) =>
      makeMessage(String(1000 - index), TAGGER, 'biasa', [], 1000 - index));
    const channel = fakeChannel({
      pages: [firstPage, [makeMessage('9', TAGGER, `<@${AUTHOR}>`, [AUTHOR], 9)]],
    });
    const result = await snipe.findLastMention({ channel, targetId: AUTHOR, maxScan: 200 });
    assert.equal(result.message.id, '9');
    assert.equal(result.scanned, 101);
    assert.equal(channel.queries.length, 2);
    assert.equal(channel.queries[1].before, '901');
  });

  test('berhenti di batas maxScan dan melaporkan tidak ketemu', async () => {
    const channel = fakeChannel({
      pages: [[makeMessage('1', TAGGER, 'biasa', [], 1)]],
    });
    const result = await snipe.findLastMention({ channel, targetId: AUTHOR, maxScan: 100 });
    assert.equal(result.message, null);
    assert.equal(result.scanned, 1);
    assert.equal(result.matches, 0);
  });
});

describe('handleSnipeCommand', () => {
  test('menampilkan embed mention terakhir untuk pemanggil', async () => {
    const channel = fakeChannel({
      pages: [[makeMessage('7', TAGGER, `oi <@${AUTHOR}>`, [AUTHOR], 1700000000000)]],
    });
    const message = fakeMessage({ channel });
    const embeds = [];
    await snipe.handleSnipeCommand(message, [], 'd', {
      send: payload => message.sent.push(payload),
      sendEmbed: embed => embeds.push(embed),
    });

    assert.equal(embeds.length, 1);
    const data = embeds[0].data;
    assert.equal(data.url, `https://discord.com/channels/g1/${CHANNEL}/7`);
    assert.equal(data.description, `oi <@${AUTHOR}>`);
    const fields = Object.fromEntries(data.fields.map(field => [field.name, field.value]));
    assert.match(fields['👤 Men-tag'], new RegExp(TAGGER));
    assert.match(fields['📊 Posisi'], /Pesan ke-1/);
  });

  test('memberi tahu kalau tidak ada mention dalam batas pemindaian', async () => {
    const channel = fakeChannel({ pages: [[makeMessage('1', TAGGER, 'biasa', [], 1)]] });
    const message = fakeMessage({ channel });
    await snipe.handleSnipeCommand(message, ['--limit', '100'], 'd', {
      send: payload => message.sent.push(payload),
      sendEmbed: () => { throw new Error('tidak boleh ada embed'); },
    });
    assert.match(message.sent[0].content, /Tidak ada mention/);
    assert.match(message.sent[0].content, /1 pesan terakhir/);
  });

  test('menolak kalau bot tidak bisa membaca riwayat', async () => {
    const channel = fakeChannel({ permissions: false });
    const message = fakeMessage({ channel });
    await snipe.handleSnipeCommand(message, [], 'd', { send: payload => message.sent.push(payload) });
    assert.match(message.sent[0].content, /Read Message History/);
    assert.equal(channel.queries.length, 0);
  });

  test('memakai channel lain kalau disebutkan', async () => {
    const other = fakeChannel({ pages: [[makeMessage('5', TAGGER, `<@${AUTHOR}>`, [AUTHOR], 5)]] });
    const message = fakeMessage();
    message.client.channels = { cache: new Map([[CHANNEL, other]]), fetch: async () => other };
    message.guild = { channels: { cache: new Map([[CHANNEL, other]]), fetch: async () => other } };
    const embeds = [];
    await snipe.handleSnipeCommand(message, [`<#${CHANNEL}>`], 'd', {
      send: payload => message.sent.push(payload),
      sendEmbed: embed => embeds.push(embed),
    });
    assert.equal(embeds.length, 1);
  });
});

describe('perintah slash snipe', () => {
  test('membalas dengan embed mention terakhir', async () => {
    const channel = fakeChannel({ pages: [[makeMessage('8', TAGGER, `hai <@${AUTHOR}>`, [AUTHOR], 8)]] });
    const replies = [];
    const interaction = {
      guildId: 'g1',
      user: { id: AUTHOR },
      channel,
      client: { user: { id: 'bot' } },
      options: {
        getUser: () => null,
        getChannel: () => null,
        getInteger: () => null,
      },
      reply: payload => { replies.push(payload); return payload; },
    };
    await snipe.execute(interaction);
    assert.equal(replies.length, 1);
    assert.equal(replies[0].embeds.length, 1);
  });
});
