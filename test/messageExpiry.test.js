const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const expiry = require('../src/services/messageExpiry');

function botMessage(overrides = {}) {
  return {
    author: { id: 'bot' },
    client: { user: { id: 'bot' } },
    embeds: [{}],
    components: [],
    pinned: false,
    createdTimestamp: Date.now(),
    delete: async () => {},
    ...overrides,
  };
}

describe('message expiry', () => {
  it('hanya pesan bot dengan embed/komponen, bukan pinned', () => {
    assert.equal(expiry.shouldExpire(botMessage()), true);
    assert.equal(expiry.shouldExpire(botMessage({ embeds: [], components: [{}] })), true);
    assert.equal(expiry.shouldExpire(botMessage({ embeds: [], components: [] })), false);
    assert.equal(expiry.shouldExpire(botMessage({ author: { id: 'user' } })), false);
    assert.equal(expiry.shouldExpire(botMessage({ pinned: true })), false);
  });

  it('menghapus pesan setelah kedaluwarsa', async () => {
    let deleted = 0;
    const message = botMessage({ delete: async () => { deleted += 1; } });
    assert.equal(expiry.schedule(message, 20), true);
    await new Promise(resolve => setTimeout(resolve, 60));
    assert.equal(deleted, 1);
  });
});
