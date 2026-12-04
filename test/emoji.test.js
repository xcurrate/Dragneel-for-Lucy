const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { parsePrefixInput } = require('../src/commands/prefix');
const emoji = require('../src/commands/emoji');

describe('emoji command', () => {
  it('mengenali d emoji add', () => {
    assert.deepEqual(parsePrefixInput('d emoji add lucy', 'd'), {
      sub: 'emoji', rawSub: 'emoji', args: ['add', 'lucy'],
    });
  });

  it('membersihkan nama emoji dan membatasi panjangnya', () => {
    assert.equal(emoji.safeName('My Cool Emoji.png'), 'My_Cool_Emoji');
    assert.equal(emoji.safeName('x'), 'emoji');
    assert.ok(emoji.safeName('a'.repeat(100)).length <= 32);
  });

  it('mengubah token emoji custom menjadi URL CDN', () => {
    assert.equal(
      emoji.emojiUrlFromToken('<a:lucy:123456789012345678>'),
      'https://cdn.discordapp.com/emojis/123456789012345678.gif?size=128&quality=lossless',
    );
    assert.equal(emoji.urlFromArgs(['lucy', '<:cat:123456789012345678>']), 'https://cdn.discordapp.com/emojis/123456789012345678.png?size=128&quality=lossless');
  });
});
