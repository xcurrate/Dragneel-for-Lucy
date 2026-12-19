const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const chessPrefix = require(path.join(ROOT, 'src/chess/prefix'));
const manager = require(path.join(ROOT, 'src/chess/manager'));
const database = require(path.join(ROOT, 'src/chess/database'));
const ai = require(path.join(ROOT, 'src/chess/ai'));
const fakes = require(path.join(__dirname, 'fixtures', 'chessFakes'));

const CHALLENGER = '111111111111111111';
const OPPONENT = '222222222222222222';

let tempDir;

// Fake client + pesan supaya `refreshBoard` bisa mengedit pesan papan yang sudah
// dikirim, sama seperti perilaku Discord sebenarnya.
function makeClient() {
  const messages = new Map();
  const channel = { id: 'chan-1', messages: { fetch: async id => messages.get(id) || null } };
  return {
    channels: { cache: new Map([['chan-1', channel]]), fetch: async () => channel },
    messages,
    edits: [],
    seq: 0,
  };
}

function makeMessage(content, { userId = CHALLENGER, mentions = [], client, member, guild } = {}) {
  const replies = [];
  const message = {
    content,
    guildId: 'guild-1',
    guild,
    channelId: 'chan-1',
    author: { id: userId, bot: false, username: 'user' + userId, globalName: 'User ' + userId },
    mentions: { users: { first: () => mentions[0] || null } },
    member: member || { permissions: { has: () => false } },
    client,
    reply: async payload => {
      if (client) client.seq += 1;
      const sent = {
        id: 'msg-' + (client?.seq || replies.length + 1),
        channelId: 'chan-1',
        edit: async edited => { client?.edits.push(edited); },
      };
      replies.push(payload);
      client?.messages.set(sent.id, sent);
      return sent;
    },
  };
  return { message, replies };
}

function run(content, options = {}) {
  const { message, replies } = makeMessage(content, options);
  const args = content.split(/\s+/).slice(2);
  return chessPrefix.handleChessCommand(message, args, 'd', options.deps)
    .then(() => ({ replies, message }));
}

function lastReply(replies) {
  return replies[replies.length - 1];
}

function idsOf(payload) {
  return fakes.customIds(payload);
}

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chess-prefix-'));
  process.chdir(tempDir);
  database.close();
  manager.pruneChallenges(Number.MAX_SAFE_INTEGER);
  manager.setNotifier(null);
});

afterEach(() => {
  database.close();
  manager.pruneChallenges(Number.MAX_SAFE_INTEGER);
  manager.setNotifier(null);
  process.chdir(ROOT);
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe('chess prefix · bantuan dan parsing', () => {
  it('menampilkan bantuan saat tanpa subcommand', async () => {
    const { replies } = await run('d chess');
    const embed = lastReply(replies).embeds[0].data;
    assert.match(embed.title, /Bantuan/);
    const text = embed.fields.map(field => field.value).join('\n');
    assert.match(text, /chess play/);
    assert.match(text, /chess move e2e4/);
    assert.match(text, /bebas/);
  });

  it('menerjemahkan kata warna dan kesulitan', () => {
    assert.equal(chessPrefix.parseColor('Putih'), 'white');
    assert.equal(chessPrefix.parseColor('hitam'), 'black');
    assert.equal(chessPrefix.parseColor('acak'), 'random');
    assert.equal(chessPrefix.parseColor('xyz'), null);
    assert.equal(chessPrefix.parseDifficulty('mudah'), 'easy');
    assert.equal(chessPrefix.parseDifficulty('SEDANG'), 'medium');
    assert.equal(chessPrefix.parseDifficulty('sulit'), 'hard');
    assert.equal(chessPrefix.parseDifficulty('mustahil'), null);
  });
});

describe('chess prefix · alur PvP', () => {
  it('membuat tantangan dengan mention lawan dan warna pilihan', async () => {
    const client = makeClient();
    const { replies } = await run('d chess play <@' + OPPONENT + '> hitam', { client, mentions: [{ id: OPPONENT, bot: false }] });
    const payload = lastReply(replies);
    assert.match(payload.content, /222/);
    assert.ok(idsOf(payload).some(id => id.startsWith('chess:ca:')));
    assert.equal(database.listActiveGames().length, 0);
    assert.equal(manager.listChallenges().length, 1);
  });

  it('menolak tanpa mention, menantang diri sendiri, dan menantang bot', async () => {
    const noMention = await run('d chess play');
    assert.match(lastReply(noMention.replies).content, /Sebut lawannya/);

    const self = await run('d chess play <@' + CHALLENGER + '>', { mentions: [{ id: CHALLENGER, bot: false }] });
    assert.match(lastReply(self.replies).content, /dirimu sendiri/);

    const bot = await run('d chess play <@999999999999999999>', { mentions: [{ id: '999999999999999999', bot: true }] });
    assert.match(lastReply(bot.replies).content, /tidak bisa menantang bot/);
  });

  it('menerima tantangan lewat `d chess accept` lalu bisa jalan dengan koordinat', async () => {
    const client = makeClient();
    await run('d chess play <@' + OPPONENT + '> putih', { client, mentions: [{ id: OPPONENT, bot: false }] });

    const accepted = await run('d chess accept', { client, userId: OPPONENT });
    const board = lastReply(accepted.replies);
    assert.equal(board.files.length, 1);
    const game = database.listActiveGames()[0];
    assert.equal(game.mode, 'pvp');
    assert.equal(game.white_id, CHALLENGER);
    assert.equal(game.black_id, OPPONENT);
    assert.equal(game.message_id, 'msg-2');

    await run('d chess move e2e4', { client, userId: CHALLENGER });
    assert.equal(manager.parseMoves(database.getGame(game.game_id).moves).length, 1);
    const edited = client.edits[client.edits.length - 1];
    assert.match(edited.embeds[0].data.description, /e4/);

    const illegal = await run('d chess move e2e5', { client, userId: OPPONENT });
    assert.match(lastReply(illegal.replies).content, /tidak legal/i);
    assert.equal(manager.parseMoves(database.getGame(game.game_id).moves).length, 1);
  });

  it('bisa jalan dengan notasi bidak tanpa kotak asal', async () => {
    const client = makeClient();
    await run('d chess play <@' + OPPONENT + '> putih', { client, mentions: [{ id: OPPONENT, bot: false }] });
    await run('d chess accept', { client, userId: OPPONENT });
    const game = database.listActiveGames()[0];

    await run('d chess move e4', { client, userId: CHALLENGER });
    await run('d chess move e5', { client, userId: OPPONENT });
    await run('d chess move Nf3', { client, userId: CHALLENGER });

    const moves = manager.parseMoves(database.getGame(game.game_id).moves).map(move => move.san);
    assert.deepEqual(moves, ['e4', 'e5', 'Nf3']);
    const edited = client.edits[client.edits.length - 1];
    assert.match(edited.embeds[0].data.description, /Nf3/);

    const salah = await run('d chess move Qf5', { client, userId: OPPONENT });
    assert.match(lastReply(salah.replies).content, /tidak ada langkah legal/i);
    assert.equal(manager.parseMoves(database.getGame(game.game_id).moves).length, 3);
  });

  it('membuat tantangan tanpa batas waktu lewat kata `bebas`', async () => {
    const client = makeClient();
    await run('d chess play <@' + OPPONENT + '> bebas putih', { client, mentions: [{ id: OPPONENT, bot: false }] });
    const challenge = manager.listChallenges()[0];
    assert.equal(challenge.timeMode, 'unlimited');
    assert.equal(challenge.color, 'white');

    await run('d chess accept', { client, userId: OPPONENT });
    const game = database.listActiveGames()[0];
    assert.equal(game.time_mode, 'unlimited');
    assert.equal(game.white_time, 0);
    assert.equal(game.white_id, CHALLENGER);

    const embed = lastReply((await run('d chess board', { client, userId: CHALLENGER })).replies).embeds[0].data;
    assert.ok(embed.fields.some(field => field.name.includes('∞')));
    assert.match(embed.footer.text, /Tanpa batas/);
  });

  it('tanpa kata waktu, tantangan tetap 10+0', async () => {
    const client = makeClient();
    await run('d chess play <@' + OPPONENT + '> putih', { client, mentions: [{ id: OPPONENT, bot: false }] });
    assert.equal(manager.listChallenges()[0].timeMode, 'blitz');
  });

  it('menolak langkah bila belum punya pertandingan', async () => {
    const { replies } = await run('d chess move e2e4');
    assert.match(lastReply(replies).content, /tidak punya pertandingan aktif/);
  });

  it('memakai nickname dan avatar server pada kartu profil', async () => {
    const client = makeClient();
    const member = {
      displayName: 'Nick Server',
      displayAvatarURL: () => 'https://cdn.discordapp.com/guilds/1/users/222/avatars/server.png',
    };
    const guild = { members: { cache: new Map([[CHALLENGER, member]]) } };
    const unduhan = [];
    const fetchAsli = global.fetch;
    global.fetch = async url => { unduhan.push(String(url)); return { ok: false }; };
    try {
      const { message, replies } = makeMessage('d chess profile', { client, member, guild });
      await chessPrefix.handleChessCommand(message, ['profile'], 'd');
      assert.equal(lastReply(replies).files.length, 1);
      assert.deepEqual(unduhan, [member.displayAvatarURL()], 'avatar server, bukan avatar global');

      // Profil pemain lain: member diambil dari cache guild.
      const lawan = {
        displayName: 'Lawan Server',
        displayAvatarURL: () => 'https://cdn.discordapp.com/guilds/1/users/333/avatars/lawan.png',
      };
      guild.members.cache.set(OPPONENT, lawan);
      unduhan.length = 0;
      const lain = makeMessage('d chess profile <@' + OPPONENT + '>', {
        client, mentions: [{ id: OPPONENT, bot: false }], guild,
      });
      await chessPrefix.handleChessCommand(lain.message, ['profile', '<@' + OPPONENT + '>'], 'd');
      assert.equal(lastReply(lain.replies).files.length, 1);
      assert.deepEqual(unduhan, [lawan.displayAvatarURL()]);
    } finally {
      global.fetch = fetchAsli;
    }
  });

  it('menampilkan FEN dan papan lewat prefix', async () => {
    const client = makeClient();
    await run('d chess play <@' + OPPONENT + '> putih', { client, mentions: [{ id: OPPONENT, bot: false }] });
    await run('d chess accept', { client, userId: OPPONENT });
    await run('d chess move e2e4', { client, userId: CHALLENGER });

    const fen = await run('d chess fen', { client, userId: OPPONENT });
    const fenText = lastReply(fen.replies).content;
    assert.match(fenText, /giliran Hitam/);
    assert.ok(fenText.includes('`rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1`'));
    assert.equal(fenText.includes('```'), false, 'FEN harus inline code, bukan code block');

    const board = await run('d chess board', { client, userId: OPPONENT });
    assert.equal(lastReply(board.replies).files.length, 1);
  });

  it('resign dan draw bisa lewat prefix', async () => {
    const client = makeClient();
    await run('d chess play <@' + OPPONENT + '> putih', { client, mentions: [{ id: OPPONENT, bot: false }] });
    await run('d chess accept', { client, userId: OPPONENT });

    await run('d chess draw', { client, userId: CHALLENGER });
    assert.equal(database.listActiveGames()[0].draw_offer_by, CHALLENGER);
    await run('d chess draw accept', { client, userId: OPPONENT });
    assert.equal(database.listActiveGames().length, 0);
    const finished = database.listGamesForUser(CHALLENGER, 5, 0)[0];
    assert.equal(finished.result, 'draw');
  });

  it('resign mengakhiri pertandingan', async () => {
    const client = makeClient();
    await run('d chess play <@' + OPPONENT + '> putih', { client, mentions: [{ id: OPPONENT, bot: false }] });
    await run('d chess accept', { client, userId: OPPONENT });

    await run('d chess resign', { client, userId: OPPONENT });
    const game = database.listGamesForUser(CHALLENGER, 5, 0)[0];
    assert.equal(game.status, 'finished');
    assert.equal(game.result, 'white');
    assert.equal(database.getPlayer(CHALLENGER).elo, 1216);
  });

  it('menolak tantangan lewat prefix', async () => {
    const client = makeClient();
    await run('d chess play <@' + OPPONENT + '>', { client, mentions: [{ id: OPPONENT, bot: false }] });
    const declined = await run('d chess decline', { client, userId: OPPONENT });
    assert.match(lastReply(declined.replies).content, /ditolak/);
    assert.equal(manager.listChallenges().length, 0);
    assert.equal(database.listActiveGames().length, 0);
  });
});

describe('chess prefix · statistik dan PvE', () => {
  it('menampilkan profil, leaderboard, dan riwayat', async () => {
    const client = makeClient();
    await run('d chess play <@' + OPPONENT + '> putih', { client, mentions: [{ id: OPPONENT, bot: false }] });
    await run('d chess accept', { client, userId: OPPONENT });
    await run('d chess resign', { client, userId: OPPONENT });

    const profile = await run('d chess profile', { client });
    const card = lastReply(profile.replies);
    assert.equal(card.embeds, undefined, 'profil hanya gambar, tanpa teks');
    assert.equal(card.files.length, 1, 'profil dikirim sebagai kartu gambar');
    assert.equal(card.files[0].name, 'chess-profile.png');
    assert.ok(Buffer.isBuffer(card.files[0].attachment), 'lampiran berupa PNG');
    assert.equal(card.files[0].attachment.subarray(1, 4).toString(), 'PNG');

    const other = await run('d chess profile <@' + OPPONENT + '>', { client, mentions: [{ id: OPPONENT, bot: false }] });
    const otherCard = lastReply(other.replies);
    assert.equal(otherCard.files.length, 1, 'profil pemain lain juga dikirim');
    assert.equal(otherCard.embeds, undefined);

    const lb = await run('d chess lb', { client });
    assert.match(lastReply(lb.replies).embeds[0].data.title, /Leaderboard/);

    const history = await run('d chess history', { client });
    assert.match(lastReply(history.replies).embeds[0].data.description, /menang/);
  });

  it('menolak PvE tanpa Stockfish dengan instruksi yang jelas', async () => {
    const previous = process.env.STOCKFISH_PATH;
    process.env.STOCKFISH_PATH = '/tmp/tidak-ada-stockfish';
    try {
      const { replies } = await run('d chess ai mudah');
      assert.match(lastReply(replies).content, /STOCKFISH_PATH/);
      assert.equal(database.listActiveGames().length, 0);
    } finally {
      if (previous === undefined) delete process.env.STOCKFISH_PATH;
      else process.env.STOCKFISH_PATH = previous;
    }
  });

  it('memulai PvE lewat prefix dan menjalankan langkah AI', async t => {
    if (!ai.isAvailable()) return t.skip('Stockfish tidak tersedia di mesin ini');
    const client = makeClient();
    const started = await run('d chess ai mudah hitam bebas', { client });
    assert.equal(lastReply(started.replies).files.length, 1);

    const game = database.listActiveGames()[0];
    assert.equal(game.mode, 'pve');
    assert.equal(game.time_mode, 'unlimited');
    assert.equal(game.black_id, CHALLENGER);
    assert.equal(manager.parseMoves(database.getGame(game.game_id).moves).length, 1);

    await run('d chess move e7e5', { client, userId: CHALLENGER });
    assert.equal(manager.parseMoves(database.getGame(game.game_id).moves).length, 3);
  });

  it('menampilkan bantuan untuk subcommand yang tidak dikenal', async () => {
    const { replies } = await run('d chess ngawur');
    assert.match(lastReply(replies).embeds[0].data.title, /Bantuan/);
  });
});

describe('chess prefix · routing dari dispatcher', () => {
  it('mengenali `d chess` dan alias `d catur`', async () => {
    const { parsePrefixInput } = require(path.join(ROOT, 'src/commands/prefix'));
    assert.equal(parsePrefixInput('d chess lb', 'd').sub, 'chess');
    assert.deepEqual(parsePrefixInput('d catur profile @x', 'd').args, ['profile', '@x']);
  });

  it('meneruskan perintah ke handler chess lewat handlePrefixCommand', async () => {
    const { handlePrefixCommand } = require(path.join(ROOT, 'src/commands/prefix'));
    const client = makeClient();
    const { message, replies } = makeMessage('d chess profile', { client });
    await handlePrefixCommand(message, null);
    const payload = lastReply(replies);
    assert.equal(payload.files.length, 1);
    assert.equal(payload.files[0].name, 'chess-profile.png');
  });
});
