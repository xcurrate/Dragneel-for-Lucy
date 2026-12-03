const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createCanvas } = require('@napi-rs/canvas');
const maker = require('../src/services/stickerMaker');
const sticker = require('../src/commands/sticker');

function pngBuffer() {
  const canvas = createCanvas(64, 64);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ff0000';
  ctx.fillRect(0, 0, 64, 64);
  return canvas.toBuffer('image/png');
}

describe('sticker maker', () => {
  it('PNG menjadi 320x320 PNG <=512KB', async () => {
    const out = await maker.convertToSticker(pngBuffer(), 'image/png');
    assert.ok(out.length <= maker.MAX_STICKER_BYTES);
    assert.equal(out.subarray(0, 4).toString('hex'), '89504e47');
  });

  it('GIF dikonversi ke PNG/APNG', async () => {
    const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
    const out = await maker.convertToSticker(gif, 'image/gif');
    assert.equal(out.subarray(0, 4).toString('hex'), '89504e47');
  });

  it('safeName dan tags', () => {
    assert.equal(sticker.safeName('Kucing Lucu!.gif'), 'Kucing_Lucu');
    assert.equal(sticker.safeName('x'), 'sticker');
    assert.equal(sticker.tagsFrom('a, b;c'), 'a, b, c');
  });

  it('mediaFromMessage membaca attachment', async () => {
    const media = await sticker.mediaFromMessage({ attachments: [{ url: 'https://x/a.png', name: 'a.png', contentType: 'image/png' }] });
    assert.equal(media.url, 'https://x/a.png');
  });
});

describe('sticker command', () => {
  it('membuat sticker dari media', async () => {
    const png = pngBuffer();
    const originalFetch = global.fetch;
    global.fetch = async () => ({
      ok: true,
      headers: { get: () => 'image/png' },
      arrayBuffer: async () => png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength),
    });
    let created = null;
    const sent = [];
    const message = {
      guild: { stickers: { create: async payload => { created = payload; return { name: payload.name, id: 's1' }; } } },
      member: { permissions: { has: () => true } },
      author: { id: 'u', username: 'Ani' },
      attachments: [{ url: 'https://x/a.png', name: 'a.png', contentType: 'image/png' }],
    };
    try {
      await sticker.handleStickerCommand(message, ['add', 'Kucing Lucu', 'kucing, lucu'], 'd', { send: (m, payload) => sent.push(payload) });
    } finally {
      global.fetch = originalFetch;
    }
    assert.ok(created);
    assert.equal(created.name, 'Kucing_Lucu');
    assert.equal(created.tags, 'kucing, lucu');
    assert.equal(created.attachment.subarray(0, 4).toString('hex'), '89504e47');
    assert.equal(sent.length, 1);
  });
});
