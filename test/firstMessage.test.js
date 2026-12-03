const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const first = require('../src/commands/firstMessage');
const { parsePrefixInput } = require('../src/commands/prefix');

describe('first message', () => {
  it('mengambil pesan paling awal', async () => {
    const channel = {
      messages: {
        fetch: async () => ({
          values: () => [
            { id: '3', createdTimestamp: 300 },
            { id: '1', createdTimestamp: 100 },
            { id: '2', createdTimestamp: 200 },
          ],
        }),
      },
    };
    const message = await first.fetchFirstMessage(channel);
    assert.equal(message.id, '1');
  });

  it('handler membalas URL pesan pertama', async () => {
    const sent = [];
    const message = {
      guildId: 'g',
      channel: {
        id: 'c',
        isTextBased: () => true,
        messages: { fetch: async () => ({ values: () => [{ id: 'm1', createdTimestamp: 1 }] }) },
      },
      reply: async payload => sent.push(payload),
    };
    await first.handleFirstCommand(message, [], 'd');
    assert.match(sent[0].content, /channels\/g\/c\/m1/);
  });

  it('alias first/jump dikenali', () => {
    assert.equal(parsePrefixInput('d first', 'd').sub, 'first');
    assert.equal(parsePrefixInput('d jump', 'd').sub, 'first');
  });
});
