const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

let tempDir;

function resetModules() {
  for (const key of Object.keys(require.cache)) {
    if (/appEmoji|helpPages|ui\/panel|services\/lucyCounter|services\/mathRace|services\/questHelper|services\/family100|chess\/components/.test(key)) {
      delete require.cache[key];
    }
  }
}

function load() {
  return require('../src/services/appEmoji');
}

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dragneel-appemoji-'));
  process.chdir(tempDir);
  resetModules();
});

afterEach(() => {
  resetModules();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

function fakeEmoji(name, id) {
  return { id, name, toString: () => `<:${name}:${id}>` };
}

function fakeClient({ appEmojis = [], withApplication = true } = {}) {
  const created = [];
  const store = new Map(appEmojis.map(emoji => [emoji.name, emoji]));
  // Discord hanya menerima snowflake 17-19 digit; id pendek membuat parser
  // emoji menolak token dan menganggapnya emoji unicode.
  let nextId = 500000000000000000;
  const client = { user: { id: 'bot-user' } };
  if (withApplication) {
    client.application = {
      emojis: {
        created,
        fetch: async () => store,
        create: async ({ name }) => {
          const emoji = fakeEmoji(name, String(++nextId));
          created.push(name);
          store.set(name, emoji);
          return emoji;
        },
      },
    };
  }
  return client;
}

describe('app emoji · fallback', () => {
  it('memakai unicode bawaan selama emoji belum terunggah', () => {
    const { appEmoji } = load();
    assert.equal(appEmoji.emoji('chess_pawn', '♟️'), '♟️');
    assert.equal(appEmoji.label('ui_gear', 'Admin', '⚙️'), '⚙️ Admin');
    assert.equal(appEmoji.emoji('tidak_ada'), '');
  });

  it('aset lengkap: setiap key punya PNG di assets/app-emojis', () => {
    const { appEmoji } = load();
    for (const def of appEmoji.DEFS) {
      const file = path.join(appEmoji.ASSET_DIR, def.file);
      const stat = fs.statSync(file);
      assert.ok(stat.size > 0 && stat.size <= 256 * 1024, `${def.file} ${stat.size}`);
    }
    assert.equal(appEmoji.DEFS.length, 36);
  });
});

describe('app emoji · unggah', () => {
  it('mengunggah semua emoji yang belum ada lalu memakai tokennya', async () => {
    const { appEmoji } = load();
    const client = fakeClient();
    await appEmoji.sync(client);

    assert.equal(client.application.emojis.created.length, 36);
    assert.match(appEmoji.emoji('chess_pawn', '♟️'), /^<:chess_pawn:\d+>$/);
    assert.match(appEmoji.label('f100_gold', 'Juara', '🥇'), /^<:f100_gold:\d+> Juara$/);

    const cache = JSON.parse(fs.readFileSync(path.join(tempDir, 'data', 'app-emojis.json'), 'utf8'));
    assert.match(cache.ui_ok, /^<:ui_ok:\d+>$/);
  });

  it('memakai emoji aplikasi yang sudah ada tanpa mengunggah ulang', async () => {
    const { appEmoji } = load();
    const client = fakeClient({ appEmojis: [fakeEmoji('chess_pawn', '321')] });
    await appEmoji.sync(client);

    assert.equal(client.application.emojis.created.includes('chess_pawn'), false);
    assert.equal(appEmoji.emoji('chess_pawn'), '<:chess_pawn:321>');
    assert.equal(client.application.emojis.created.length, 35);
  });

  it('tidak mengunggah apa pun bila daftar emoji gagal diambil', async () => {
    const { appEmoji } = load();
    const client = fakeClient();
    client.application.emojis.fetch = async () => { throw new Error('503'); };
    await appEmoji.sync(client);
    assert.equal(client.application.emojis.created.length, 0);
    assert.equal(appEmoji.emoji('chess_pawn', '♟️'), '♟️');
  });

  it('cache dipakai lagi setelah modul dimuat ulang (restart)', async () => {
    const first = load();
    await first.appEmoji.sync(fakeClient());
    const token = first.appEmoji.emoji('ui_chart');

    resetModules();
    const second = load();
    assert.equal(second.appEmoji.emoji('ui_chart'), token);
  });

  it('tanpa client/aplikasi tidak melempar error', async () => {
    const { appEmoji } = load();
    await appEmoji.sync(null);
    await appEmoji.sync(fakeClient({ withApplication: false }));
    assert.equal(appEmoji.emoji('ui_ok', '✅'), '✅');
  });
});

describe('app emoji · tampilan help, catur, dan Family 100', () => {
  it('judul help memakai token saat emoji tersedia', async () => {
    const { appEmoji } = load();
    await appEmoji.sync(fakeClient());
    resetModules();

    const { helpEmbed } = require('../src/ui/panel');
    const embed = helpEmbed('d', { isAdmin: true }).data;
    assert.match(embed.title, /^<:ui_flame:\d+> Bantuan Boss Tracker$/);
    assert.match(embed.fields.at(-1).name, /^<:ui_gear:\d+> Admin$/);
    // Ikon yang diganti tidak boleh menyisakan unicode (field lain di luar
    // cakupan emoji kustom, mis. Dukungan, tetap memakai unicode).
    const replaced = [embed.title, embed.fields[0].name, embed.fields.at(-1).name].join(' ');
    assert.doesNotMatch(replaced, /[\u{1F300}-\u{1FAFF}]/u);
  });

  it('halaman help memakai token pada kategori dan judul', async () => {
    const { appEmoji } = load();
    await appEmoji.sync(fakeClient());
    const clipboardId = appEmoji.emoji('ui_clipboard').match(/:(\d+)>/)[1];
    resetModules();

    const help = require('../src/ui/helpPages');
    const row = help.helpCategoryRow('u1', { selected: 'games' });
    const options = row.components[0].options.map(option => option.data.emoji);
    assert.equal(options[0].id, clipboardId);

    const embed = help.helpCategoryEmbed('d', 'games').data;
    assert.match(embed.title, /^<:ui_gamepad:\d+> Game & Dex — Detail$/);
    assert.match(embed.fields[0].name, /^<:ui_dice:\d+> Family 100$/);
  });

  it('embed catur memakai token bidak dan pedang', async () => {
    const { appEmoji } = load();
    await appEmoji.sync(fakeClient());
    resetModules();

    const components = require('../src/chess/components');
    const embed = components.challengeEmbed({
      id: 'c1', challengerId: 'u1', opponentId: 'u2', color: 'white', timeMode: 'blitz', expiresAt: Date.now() + 60000,
    }).data;
    assert.match(embed.title, /^<:chess_swords:\d+> Tantangan Catur$/);
  });

  it('bantuan Family 100 memakai token dadu dan kategori', async () => {
    const { appEmoji } = load();
    await appEmoji.sync(fakeClient());
    resetModules();

    const family100 = require('../src/services/family100');
    const embed = family100.helpEmbed('d').data;
    assert.match(embed.title, /^<:ui_dice:\d+> Family 100 — Cara Pakai$/);
    assert.match(embed.fields.map(field => field.name).join(' '), /<:ui_gamepad:\d+> Ronde/);
    assert.match(embed.fields.map(field => field.name).join(' '), /<:ui_gear:\d+> Moderator & Developer/);
  });
});

describe('app emoji · medali leaderboard', () => {
  it('medal() memakai emoji f100_* yang sudah ada', async () => {
    const { appEmoji } = load();
    assert.equal(appEmoji.medal(1), '🥇');
    assert.equal(appEmoji.medal(2), '🥈');
    assert.equal(appEmoji.medal(3), '🥉');
    assert.equal(appEmoji.medal(4), '');

    await appEmoji.sync(fakeClient());
    assert.match(appEmoji.medal(1), /^<:f100_gold:\d+>$/);
    assert.match(appEmoji.medal(3), /^<:f100_bronze:\d+>$/);
  });

  it('leaderboard Lucy memakai piala dan medali kustom', async () => {
    const { appEmoji } = load();
    await appEmoji.sync(fakeClient());
    resetModules();

    const counter = require('../src/services/lucyCounter');
    const guild = {
      users: {
        u1: { name: 'Satu', days: { '2026-12-18': 9 } },
        u2: { name: 'Dua', days: { '2026-12-18': 5 } },
        u3: { name: 'Tiga', days: { '2026-12-18': 2 } },
        u4: { name: 'Empat', days: { '2026-12-18': 1 } },
      },
    };
    const embed = counter.leaderboardEmbed(guild, '2026-12-18', false).data;
    assert.match(embed.title, /^<:ui_trophy:\d+> Daily Server Lucy Leaderboard$/);
    const lines = embed.description.split('\n');
    assert.match(lines[0], /^<:f100_gold:\d+> /);
    assert.match(lines[1], /^<:f100_silver:\d+> /);
    assert.match(lines[2], /^<:f100_bronze:\d+> /);
    assert.match(lines[3], /^4\. /);
  });

  it('leaderboard catur, Cepat Tepat, dan helper quest memakai ikon kustom', async () => {
    const { appEmoji } = load();
    await appEmoji.sync(fakeClient());
    resetModules();

    const components = require('../src/chess/components');
    const chess = components.leaderboardEmbed([
      { rank: 1, user_id: 'u1', elo: 1500, wins: 3, losses: 1, draws: 0, winRate: '75%' },
      { rank: 4, user_id: 'u4', elo: 1200, wins: 1, losses: 2, draws: 0, winRate: '33%' },
    ]).data;
    assert.match(chess.title, /^<:ui_trophy:\d+> Leaderboard Catur Global$/);
    assert.match(chess.description.split('\n')[0], /^<:f100_gold:\d+> /);
    assert.match(chess.description.split('\n')[1], /^\*\*#4\*\* /);

    const mathRace = require('../src/services/mathRace');
    assert.match(mathRace.leaderboardView('guild-x', 'alltime').embed.data.title, /^<:ui_trophy:\d+> Cepat Tepat — All-Time$/);

    const questHelper = require('../src/services/questHelper');
    const payload = questHelper.leaderboardPayload('guild-x');
    assert.match(payload.embeds[0].data.title, /^<:ui_trophy:\d+> Leaderboard Helper Quest$/);
  });
});
