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
    edit: async () => {},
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

  it('embed: tambah footer kedaluwarsa dan hapus komponen', async () => {
    let edited = null;
    const message = botMessage({ edit: async payload => { edited = payload; } });
    assert.equal(expiry.schedule(message, 20), true);
    await new Promise(resolve => setTimeout(resolve, 60));
    assert.ok(edited);
    assert.deepEqual(edited.components, []);
    assert.match(edited.embeds[0].footer.text, /Kedaluwarsa/);
  });

  it('V2: tombol dihapus dan teks kedaluwarsa ditambahkan', async () => {
    let edited = null;
    const raw = { components: [{ type: 17, components: [
      { type: 10, content: 'hi' },
      { type: 1, components: [{ type: 2, custom_id: 'x' }] },
    ] }] };
    const message = botMessage({
      embeds: [],
      components: raw.components,
      toJSON: () => raw,
      edit: async payload => { edited = payload; },
    });
    assert.equal(expiry.schedule(message, 20), true);
    await new Promise(resolve => setTimeout(resolve, 60));
    assert.ok(edited);
    const json = JSON.stringify(edited.components);
    assert.doesNotMatch(json, /"type":1[,}]/);
    assert.doesNotMatch(json, /custom_id/);
    assert.match(json, /Kedaluwarsa/);
  });
});
