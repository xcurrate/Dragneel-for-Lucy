const { describe, it } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { PNG } = require('pngjs');

const ROOT = path.join(__dirname, '..');
const card = require(path.join(ROOT, 'src/chess/profileCard'));
const config = require(path.join(ROOT, 'src/chess/config'));

const PROFILE = {
  user_id: '1', elo: 1437, wins: 21, losses: 9, draws: 4, games: 34, rank: 7, winRate: '61.8%', pveGames: 12,
};

function decode(buffer) {
  return PNG.sync.read(buffer);
}

// Donut win rate memakai hijau khas (#48bb78). Menghitung piksel hijau di area
// kanan kartu cukup untuk membuktikan lengkungannya tergambar, tanpa perlu tahu
// koordinat internal donut. Area kotak statistik sengaja tidak dihitung karena
// aksen "Menang" juga hijau walau nilainya nol.
const DONUT = { x1: 700, y1: 150, x2: 930, y2: 390 };

function greenish(png) {
  let total = 0;
  for (let y = DONUT.y1; y < DONUT.y2; y += 1) {
    for (let x = DONUT.x1; x < DONUT.x2; x += 1) {
      const index = (png.width * y + x) * 4;
      const r = png.data[index];
      const g = png.data[index + 1];
      const b = png.data[index + 2];
      if (g > r + 40 && g > b + 40) total += 1;
    }
  }
  return total;
}

describe('chess profile card', () => {
  it('menghasilkan PNG seukuran kartu', async () => {
    const buffer = await card.renderProfileCard({ name: 'xcurrate', profile: PROFILE, recent: ['win'] });
    assert.equal(buffer.subarray(1, 4).toString(), 'PNG');
    const png = decode(buffer);
    assert.equal(png.width, config.PROFILE_CARD.width);
    assert.equal(png.height, config.PROFILE_CARD.height);
  });

  it('tetap jadi untuk pemain tanpa pertandingan', async () => {
    const kosong = { user_id: '2', elo: 1437, wins: 0, losses: 0, draws: 0, games: 0, rank: null, pveGames: 0 };
    const png = decode(await card.renderProfileCard({ name: 'pemain baru', profile: kosong }));
    assert.equal(png.width, config.PROFILE_CARD.width);
    assert.ok(greenish(png) < 50, 'tanpa kemenangan tidak ada lengkungan hijau');
  });

  it('menggambar lengkungan win rate saat ada kemenangan', async () => {
    const png = decode(await card.renderProfileCard({ name: 'xcurrate', profile: PROFILE, recent: [] }));
    assert.ok(greenish(png) > 500, 'donut hijau harus tergambar');
  });

  it('mengirim gambar saja tanpa embed teks', async () => {
    const user = { id: '1', username: 'xcurrate', globalName: 'xcurrate' };
    const payload = await card.profileMessage(user, PROFILE, ['win', 'loss']);
    assert.equal(payload.files.length, 1);
    assert.equal(payload.files[0].name, card.ATTACHMENT_NAME);
    assert.equal(payload.embeds, undefined, 'tidak ada teks yang menemani gambar');
  });

  it('jatuh ke embed teks kalau render gagal', async () => {
    const user = { id: '1', username: 'xcurrate', globalName: 'xcurrate' };
    const rusak = { user_id: '1', elo: 1200, wins: 1, losses: 0, draws: 0, games: 1, pveGames: 0 };
    // Getter yang gagal sekali: kartu gagal digambar, embed cadangan tetap bisa dibaca.
    let reads = 0;
    Object.defineProperty(rusak, 'rank', {
      get() {
        reads += 1;
        if (reads === 1) throw new Error('render rusak');
        return 3;
      },
    });
    const payload = await card.profileMessage(user, rusak, []);
    assert.equal(payload.files, undefined);
    assert.match(payload.embeds[0].data.title, /Profil Catur/);
  });

  it('mengutamakan identitas server kalau member tersedia', () => {
    const member = {
      displayName: 'Nick Server',
      displayAvatarURL: () => 'https://cdn.discordapp.com/guilds/1/users/2/avatars/a.png',
    };
    const user = {
      id: '2',
      username: 'global',
      globalName: 'Global Name',
      displayAvatarURL: () => 'https://cdn.discordapp.com/avatars/2/b.png',
    };
    assert.equal(card.displayName(user, { user_id: '2' }, member), 'Nick Server');
    assert.equal(card.avatarUrlOf(user, member), member.displayAvatarURL());
    assert.equal(card.displayName(user, { user_id: '2' }), 'Global Name');
    assert.equal(card.avatarUrlOf(user), user.displayAvatarURL());
    assert.equal(card.avatarUrlOf({ id: '3' }), null);
  });

  it('memetakan Elo ke tingkatan dan sisa Elo ke tingkatan berikutnya', () => {
    assert.equal(config.tierOf(900).name, 'Pion');
    assert.equal(config.tierOf(1200).name, 'Kuda');
    assert.equal(config.tierOf(1800).name, 'Raja');
    const progress = config.tierProgress(1200);
    assert.equal(progress.next.name, 'Uskup');
    assert.equal(progress.toNext, 50);
    assert.ok(progress.progress > 0 && progress.progress < 1);
    assert.equal(config.tierProgress(1800).next, null);
  });
});
