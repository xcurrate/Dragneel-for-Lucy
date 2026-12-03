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

describe('sticker maker — kompresi animasi', () => {
  it('sampleFrames mengurangi frame dan menggabung delay', () => {
    const frames = Array.from({ length: 30 }, (_, i) => i);
    const delays = Array.from({ length: 30 }, () => 80);
    const out = maker.sampleFrames(frames, delays, 10);
    assert.equal(out.frames.length, 10);
    assert.equal(out.delays.length, 10);
    assert.equal(out.delays.reduce((a, b) => a + b, 0), 2400);
  });

  it('encodeApng memaksa hasil <=512KB', () => {
    const { createCanvas } = require('@napi-rs/canvas');
    const canvas = createCanvas(320, 320);
    const ctx = canvas.getContext('2d');
    const frames = [];
    const delays = [];
    for (let f = 0; f < 30; f += 1) {
      for (let i = 0; i < 200; i += 1) {
        ctx.fillStyle = `rgb(${(i * 37 + f * 13) % 256},${(i * 91 + f * 7) % 256},${(i * 53 + f * 29) % 256})`;
        ctx.fillRect((i * 41) % 320, (i * 67) % 320, 20, 20);
      }
      frames.push(new Uint8Array(ctx.getImageData(0, 0, 320, 320).data).buffer);
      delays.push(80);
    }
    const out = maker.encodeApng(frames, delays);
    assert.ok(out.length <= maker.MAX_STICKER_BYTES);
    assert.equal(out.subarray(0, 4).toString('hex'), '89504e47');
  });
});
