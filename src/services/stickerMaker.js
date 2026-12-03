// Konversi media (PNG/JPG/WebP/GIF) menjadi sticker Discord 320×320.
// Discord menerima PNG/APNG, bukan GIF; GIF animasi diubah ke APNG.
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const { parseGIF, decompressFrames } = require('gifuct-js');
const UPNG = require('upng-js');

const STICKER_SIZE = 320;
const MAX_STICKER_BYTES = 512 * 1024;
const MAX_MEDIA_BYTES = 10 * 1024 * 1024;

function isGif(buffer, contentType = '') {
  if (/gif/i.test(String(contentType))) return true;
  return buffer?.length > 6 && buffer.subarray(0, 3).toString('ascii') === 'GIF';
}

function fitRect(width, height) {
  const scale = Math.min(STICKER_SIZE / width, STICKER_SIZE / height);
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  return { x: Math.round((STICKER_SIZE - w) / 2), y: Math.round((STICKER_SIZE - h) / 2), w, h };
}

async function staticPng(buffer) {
  const img = await loadImage(buffer);
  const canvas = createCanvas(STICKER_SIZE, STICKER_SIZE);
  const ctx = canvas.getContext('2d');
  const rect = fitRect(img.width, img.height);
  ctx.clearRect(0, 0, STICKER_SIZE, STICKER_SIZE);
  ctx.drawImage(img, rect.x, rect.y, rect.w, rect.h);
  return canvas.toBuffer('image/png');
}

async function gifToApng(buffer) {
  const gif = parseGIF(new Uint8Array(buffer).buffer);
  const frames = decompressFrames(gif, true);
  if (!frames.length) throw new Error('GIF tidak berisi frame.');
  const width = Number(gif.lsd?.width) || frames[0].dims.width;
  const height = Number(gif.lsd?.height) || frames[0].dims.height;
  const base = createCanvas(width, height);
  const ctx = base.getContext('2d');
  const rect = fitRect(width, height);
  const rgba = [];
  const delays = [];

  for (const frame of frames) {
    const { dims, patch, delay, disposalType } = frame;
    const saved = disposalType === 3 ? ctx.getImageData(dims.left, dims.top, dims.width, dims.height) : null;
    const imageData = ctx.createImageData(dims.width, dims.height);
    imageData.data.set(patch);
    ctx.putImageData(imageData, dims.left, dims.top);

    const scaled = createCanvas(STICKER_SIZE, STICKER_SIZE);
    const sctx = scaled.getContext('2d');
    sctx.clearRect(0, 0, STICKER_SIZE, STICKER_SIZE);
    sctx.drawImage(base, rect.x, rect.y, rect.w, rect.h);
    const data = sctx.getImageData(0, 0, STICKER_SIZE, STICKER_SIZE).data;
    rgba.push(new Uint8Array(data).buffer);
    delays.push(Math.max(20, Number(delay) || 100));

    if (disposalType === 2) ctx.clearRect(dims.left, dims.top, dims.width, dims.height);
    if (disposalType === 3 && saved) ctx.putImageData(saved, dims.left, dims.top);
  }

  return encodeApng(rgba, delays);
}

// Sampling frame: ambil tiap `step` frame dan gabungkan delay-nya.
function sampleFrames(frames, delays, maxFrames) {
  if (frames.length <= maxFrames) return { frames, delays };
  const step = Math.ceil(frames.length / maxFrames);
  const outFrames = [];
  const outDelays = [];
  for (let index = 0; index < frames.length; index += step) {
    outFrames.push(frames[index]);
    outDelays.push(delays.slice(index, index + step).reduce((sum, value) => sum + value, 0));
  }
  return { frames: outFrames, delays: outDelays };
}

// Coba beberapa tingkat kompresi sampai APNG muat <=512 KB.
function encodeApng(frames, delays) {
  const candidates = [
    { frames, delays, cnum: 256 },
    { frames, delays, cnum: 128 },
  ];
  for (const maxFrames of [24, 16, 12, 8]) {
    const sampled = sampleFrames(frames, delays, maxFrames);
    for (const cnum of [256, 128, 64, 32]) {
      candidates.push({ frames: sampled.frames, delays: sampled.delays, cnum });
    }
  }
  for (const candidate of candidates) {
    const apng = UPNG.encode(candidate.frames, STICKER_SIZE, STICKER_SIZE, candidate.cnum, candidate.delays);
    if (apng.byteLength <= MAX_STICKER_BYTES) return Buffer.from(apng);
  }
  throw new Error('Sticker animasi melebihi 512 KB setelah kompresi. Coba GIF yang lebih pendek/kecil.');
}

async function convertToSticker(buffer, contentType = '') {
  if (!buffer?.length) throw new Error('Media kosong.');
  if (buffer.length > MAX_MEDIA_BYTES) throw new Error('Media terlalu besar (maks 10 MB).');
  const png = isGif(buffer, contentType) ? await gifToApng(buffer) : await staticPng(buffer);
  if (png.length > MAX_STICKER_BYTES) throw new Error('Sticker melebihi 512 KB.');
  return png;
}

module.exports = {
  convertToSticker, isGif, staticPng, gifToApng, encodeApng, sampleFrames, fitRect,
  STICKER_SIZE, MAX_STICKER_BYTES, MAX_MEDIA_BYTES,
};
