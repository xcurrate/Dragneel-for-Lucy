const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const dump = require('../src/commands/messageDump');

describe('messageDump parseSource', () => {
  it('membaca ID dan link pesan', () => {
    assert.deepEqual(dump.parseSource(['123456789012345678']), { type: 'id', id: '123456789012345678' });
    assert.deepEqual(
      dump.parseSource(['https://discord.com/channels/111111111111111111/222222222222222222/333333333333333333']),
      { type: 'link', guildId: '111111111111111111', channelId: '222222222222222222', messageId: '333333333333333333' },
    );
    assert.equal(dump.parseSource(['nope']), null);
  });
});

describe('messageDump messageData', () => {
  it('memakai toJSON dan menambah capturedAt', () => {
    const data = dump.messageData({ id: 'm', toJSON: () => ({ id: 'm', content: 'hi', components: [{ type: 17 }] }) });
    assert.equal(data.id, 'm');
    assert.equal(data.content, 'hi');
    assert.equal(data.components[0].type, 17);
    assert.ok(data.capturedAt);
  });
});

describe('messageDump channel export', () => {
  it('parseTimeRange hari ini dan rentang', () => {
    const now = Date.UTC(2026, 11, 2, 5, 0); // 12:00 WIB
    const range = dump.parseTimeRange(['08:00', '12:00'], now);
    assert.equal(range.start, Date.UTC(2026, 11, 2, 1, 0));
    assert.equal(range.end, Date.UTC(2026, 11, 2, 5, 0));
  });

  it('parseTimeRange dengan tanggal', () => {
    const range = dump.parseTimeRange(['2026-12-01', '08:00'], Date.UTC(2026, 11, 2, 5, 0));
    assert.equal(range.start, Date.UTC(2026, 11, 1, 1, 0));
    assert.equal(range.end, Date.UTC(2026, 11, 2, 5, 0));
  });

  it('buildTranscript memuat waktu, penulis, dan isi', () => {
    const txt = dump.buildTranscript({
      channel: { id: 'c', name: 'general' },
      start: Date.UTC(2026, 11, 2, 1, 0),
      end: Date.UTC(2026, 11, 2, 5, 0),
      messages: [{
        id: 'm', createdTimestamp: Date.UTC(2026, 11, 2, 1, 1), content: 'hi',
        author: { id: 'u', username: 'Ani' }, embeds: [], attachments: { values: () => [] }, components: [],
      }],
      truncated: false,
    });
    assert.match(txt, /Ani/);
    assert.match(txt, /hi/);
    assert.match(txt, /08:01:00 WIB/);
  });

  it('fetchChannelMessages memakai pagination after', async () => {
    const page = [{ id: '2', createdTimestamp: Date.UTC(2026, 11, 2, 1, 1), author: { username: 'a' }, embeds: [], attachments: { values: () => [] }, components: [] }];
    let calls = 0;
    const channel = { messages: { fetch: async () => ({ values: () => (calls++ === 0 ? page : []) }) } };
    const out = await dump.fetchChannelMessages(channel, Date.UTC(2026, 11, 2, 1, 0), Date.UTC(2026, 11, 2, 5, 0), { max: 10 });
    assert.equal(out.messages.length, 1);
    assert.equal(out.truncated, false);
  });
});

describe('messageDump thread export', () => {
  it('resolveChannel mendukung mention thread dan nama thread aktif', async () => {
    const thread = { id: '111111111111111111', name: 'diskusi', isTextBased: () => true };
    const message = {
      client: { channels: { cache: new Map([[thread.id, thread]]), fetch: async () => null } },
      guild: {
        channels: {
          cache: { find: () => undefined },
          fetchActiveThreads: async () => ({ threads: [thread] }),
        },
      },
    };
    assert.equal(await dump.resolveChannel(message, `<#${thread.id}>`), thread);
    assert.equal(await dump.resolveChannel(message, '#diskusi'), thread);
  });
});

describe('messageDump thread-created link', () => {
  it('threadIdFromCreatedMessage membaca type 18', () => {
    assert.equal(dump.threadIdFromCreatedMessage({ type: 18, reference: { channelId: '1577402869940887613' } }), '1577402869940887613');
    assert.equal(dump.threadIdFromCreatedMessage({ type: 0 }), null);
  });

  it('exportChannelMessages mengirim transcript thread', async () => {
    const msg = { id: 'm', createdTimestamp: Date.UTC(2026, 11, 2, 1, 1), content: 'hi', author: { id: 'u', username: 'Ani' }, embeds: [], attachments: { values: () => [] }, components: [] };
    const thread = { id: 't', name: 'diskusi', isTextBased: () => true, messages: { fetch: async () => ({ values: () => [msg] }) } };
    const sent = [];
    const message = { author: { send: async payload => { sent.push(payload); } }, reply: async () => {} };
    await dump.exportChannelMessages(message, thread, Date.UTC(2026, 11, 2, 1, 0), Date.UTC(2026, 11, 2, 5, 0));
    assert.equal(sent.length, 1);
    assert.ok(sent[0].files.length >= 1);
  });
});

describe('messageDump forwarded messages', () => {
  it('buildTranscript menampilkan isi pesan yang diteruskan', () => {
    const txt = dump.buildTranscript({
      channel: { id: 'c', name: 'general' },
      start: Date.UTC(2026, 11, 2, 1, 0),
      end: Date.UTC(2026, 11, 2, 5, 0),
      messages: [{
        id: 'm', createdTimestamp: Date.UTC(2026, 11, 2, 1, 1), content: '', author: { id: 'u', username: 'Ani' },
        embeds: [], attachments: { values: () => [] }, components: [],
        messageSnapshots: [{ author: { id: 'o', username: 'Original' }, content: 'isi asli', embeds: [], attachments: { values: () => [] } }],
      }],
      truncated: false,
    });
    assert.match(txt, /\[forwarded\]/);
    assert.match(txt, /isi asli/);
  });

  it('messageData menyertakan messageSnapshots', () => {
    const snap = { toJSON: () => ({ content: 'isi asli' }) };
    const data = dump.messageData({
      id: 'm',
      toJSON: () => ({ id: 'm', messageSnapshots: [] }),
      messageSnapshots: new Map([['s', snap]]),
    });
    assert.equal(data.messageSnapshots[0].content, 'isi asli');
  });
});

describe('messageDump forwarded fetch', () => {
  it('fetchForwardedMessage memakai fetchReference', async () => {
    const original = { id: 'o', content: 'isi asli' };
    const target = { reference: { type: 1, messageId: 'o', channelId: 'c' }, fetchReference: async () => original };
    assert.equal(await dump.fetchForwardedMessage({ client: {} }, target), original);
  });

  it('buildTranscript mencetak forwardedMessage hasil fetch', () => {
    const txt = dump.buildTranscript({
      channel: { id: 'c', name: 'general' },
      start: Date.UTC(2026, 11, 2, 1, 0),
      end: Date.UTC(2026, 11, 2, 5, 0),
      messages: [{
        id: 'm', createdTimestamp: Date.UTC(2026, 11, 2, 1, 1), content: '', author: { id: 'u', username: 'Ani' },
        embeds: [], attachments: { values: () => [] }, components: [], messageSnapshots: ['o'],
        forwardedMessage: { authorId: 'o', content: 'isi asli', embeds: [], attachments: [] },
      }],
      truncated: false,
    });
    assert.match(txt, /\[forwarded\] o: isi asli/);
  });
});
