const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const profile = require('../src/data/botProfile');
const pkg = require('../package.json');

const ROOT = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');

describe('bot profile · deskripsi', () => {
  it('memenuhi batas Discord', () => {
    assert.ok(profile.DESCRIPTION.length >= 100, 'deskripsi terlalu pendek');
    assert.ok(profile.DESCRIPTION.length <= 400, `deskripsi ${profile.DESCRIPTION.length} karakter, maksimal 400`);
    assert.ok(profile.BIO.length <= 190, `bio ${profile.BIO.length} karakter, maksimal 190`);
    assert.equal(profile.DESCRIPTION.trim(), profile.DESCRIPTION);
    assert.equal(profile.TAGLINE.trim(), profile.TAGLINE);
  });

  it('menyebut game mandiri dan alat bantu Lucy', () => {
    const text = profile.DESCRIPTION.toLowerCase();
    for (const keyword of ['catur', 'family 100', 'cepat tepat', 'simulasi battle', 'animal dex', 'lucy']) {
      assert.ok(text.includes(keyword), `deskripsi belum menyebut "${keyword}"`);
    }
  });
});

describe('bot profile · konsistensi teks', () => {
  it('package.json memakai tagline yang sama', () => {
    assert.equal(pkg.description, profile.TAGLINE);
  });

  it('README memuat deskripsi dan fitur game', () => {
    const readme = read('README.md');
    assert.ok(readme.includes(profile.DESCRIPTION), 'README harus memuat deskripsi yang sama');
    assert.ok(readme.includes('### Game & fun'), 'README perlu bagian game & fun');
    assert.ok(readme.includes('### Alat bantu Lucy'), 'README perlu bagian alat bantu Lucy');
  });

  it('Ketentuan Layanan menyebut fitur permainan', () => {
    const terms = read('src/dashboard/public/terms.html');
    assert.ok(terms.includes('catur PvP/PvE'));
    assert.ok(terms.includes('Family 100'));
  });

  it('presence RPC menampilkan permainan', () => {
    const { activities } = require('../src/services/rpc');
    const names = activities().map(activity => activity.name).join(' ').toLowerCase();
    assert.ok(names.includes('chess'));
    assert.ok(names.includes('family 100'));
  });

  it('bantuan panel menyebut perintah catur', () => {
    const { helpEmbed } = require('../src/ui/panel');
    const games = helpEmbed('d').data.fields.find(field => /Game & Dex/.test(field.name));
    assert.match(games.value, /chess help/);
  });
});
