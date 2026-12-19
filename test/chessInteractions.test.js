const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const chess = require(path.join(ROOT, 'src/chess'));
const manager = require(path.join(ROOT, 'src/chess/manager'));
const database = require(path.join(ROOT, 'src/chess/database'));
const ai = require(path.join(ROOT, 'src/chess/ai'));
const components = require(path.join(ROOT, 'src/chess/components'));
const fakes = require(path.join(__dirname, 'fixtures', 'chessFakes'));
const { MessageFlags } = require('discord.js');

let tempDir;

async function startPvp({ challenger = '111', opponent = '222', color = 'white' } = {}) {
  const command = fakes.chatInput({
    subcommand: 'play',
    userId: challenger,
    options: { opponent: { id: opponent, bot: false }, color },
  });
  await chess.execute(command);
  const challengePayload = fakes.payloadOf(command, 'reply');
  const acceptId = fakes.customIds(challengePayload).find(id => id.startsWith('chess:ca:'));
  const accept = fakes.button({ customId: acceptId, userId: opponent });
  await chess.handleButton(accept);
  return { game: database.listActiveGames()[0], command, accept, challengePayload };
}

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chess-interactions-'));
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

describe('chess command · registrasi', () => {
  it('mendaftarkan /chess dengan lima subcommand', () => {
    const json = chess.data.toJSON();
    assert.equal(json.name, 'chess');
    assert.deepEqual(json.options.map(option => option.name), ['play', 'ai', 'profile', 'leaderboard', 'history']);

    const play = json.options.find(option => option.name === 'play');
    assert.equal(play.options.find(option => option.name === 'opponent').required, true);
    assert.deepEqual(play.options.find(option => option.name === 'color').choices.map(choice => choice.value), ['white', 'black', 'random']);

    const aiCommand = json.options.find(option => option.name === 'ai');
    const difficulty = aiCommand.options.find(option => option.name === 'difficulty');
    assert.equal(difficulty.required, true);
    assert.deepEqual(difficulty.choices.map(choice => choice.value), ['easy', 'medium', 'hard']);
  });

  it('memakai customId pendek dan bisa dikenali router', () => {
    const game = {
      game_id: 'a'.repeat(16), mode: 'pvp', white_id: '1', black_id: '2', difficulty: null,
      fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', moves: '[]',
      white_time: 600000, black_time: 600000, status: 'active', draw_offer_by: null,
    };
    const ids = fakes.customIds({ components: components.gameRows(game) });
    assert.ok(ids.length >= 4);
    for (const id of ids) assert.ok(id.length <= 100, id + ' terlalu panjang');
    assert.ok(ids.includes('chess:mv:' + game.game_id));
    assert.ok(ids.includes('chess:fn:' + game.game_id));
    assert.equal(chess.isChessButton('chess:mv:' + game.game_id), true);
    assert.equal(chess.isChessModal('chess:mv:' + game.game_id), true);
    assert.equal(chess.isChessSelect('chess:lg:' + game.game_id), true);
    assert.equal(chess.isChessButton('lain:tombol'), false);
    assert.equal(chess.isChessModal('chess:dr:abc'), false);
  });
});

describe('chess command · alur PvP', () => {
  it('membuat tantangan, menerima, dan menampilkan papan', async () => {
    const { game, accept, challengePayload } = await startPvp();
    assert.ok(fakes.customIds(challengePayload).some(id => id.startsWith('chess:cd:')));

    const payload = fakes.payloadOf(accept, 'update');
    assert.equal(payload.files.length, 1);
    assert.equal(payload.embeds[0].data.image.url, 'attachment://board.png');
    assert.equal(game.mode, 'pvp');
    assert.equal(game.white_id, '111');
    assert.equal(game.black_id, '222');
    assert.equal(game.message_id, 'msg-1');
    assert.ok(fakes.customIds(payload).includes('chess:mv:' + game.game_id));
  });

  it('menolak accept dari pemain lain', async () => {
    const command = fakes.chatInput({ subcommand: 'play', userId: '111', options: { opponent: { id: '222', bot: false } } });
    await chess.execute(command);
    const acceptId = fakes.customIds(fakes.payloadOf(command, 'reply')).find(id => id.startsWith('chess:ca:'));

    const stranger = fakes.button({ customId: acceptId, userId: '999' });
    await chess.handleButton(stranger);
    assert.match(fakes.payloadOf(stranger, 'reply').content, /Hanya pemain yang ditantang/);
    assert.equal(database.listActiveGames().length, 0);
  });

  it('menolak tantangan ke bot dan ke diri sendiri', async () => {
    const toBot = fakes.chatInput({ subcommand: 'play', userId: '111', options: { opponent: { id: '999', bot: true } } });
    await chess.execute(toBot);
    assert.match(fakes.payloadOf(toBot, 'reply').content, /tidak bisa menantang bot/);

    const toSelf = fakes.chatInput({ subcommand: 'play', userId: '111', options: { opponent: { id: '111', bot: false } } });
    await chess.execute(toSelf);
    assert.match(fakes.payloadOf(toSelf, 'reply').content, /dirimu sendiri/);
  });

  it('memblokir pemain yang masih punya game aktif', async () => {
    await startPvp();
    const again = fakes.chatInput({ subcommand: 'play', userId: '111', options: { opponent: { id: '333', bot: false } } });
    await chess.execute(again);
    assert.match(fakes.payloadOf(again, 'reply').content, /pertandingan aktif/);
  });

  it('memproses langkah lewat modal dan menolak langkah ilegal', async () => {
    const { game } = await startPvp();
    const illegal = fakes.modal({ customId: 'chess:mv:' + game.game_id, value: 'e2e5', userId: '111' });
    await chess.handleModal(illegal);
    assert.match(fakes.payloadOf(illegal, 'followUp').content, /tidak legal/i);
    assert.equal(manager.parseMoves(database.getGame(game.game_id).moves).length, 0);

    const legal = fakes.modal({ customId: 'chess:mv:' + game.game_id, value: 'e2e4', userId: '111' });
    assert.equal(await chess.handleModal(legal), true);
    assert.ok(fakes.payloadOf(legal, 'editReply'));
    assert.equal(manager.parseMoves(database.getGame(game.game_id).moves).length, 1);
  });

  it('menolak modal dari pemain lain', async () => {
    const { game } = await startPvp();
    const stranger = fakes.modal({ customId: 'chess:mv:' + game.game_id, value: 'e2e4', userId: '999' });
    await chess.handleModal(stranger);
    assert.match(fakes.payloadOf(stranger, 'followUp').content, /bukan pemain/);
    assert.equal(manager.parseMoves(database.getGame(game.game_id).moves).length, 0);
  });

  it('tombol Move hanya membuka modal untuk pemain yang sedang bergerak', async () => {
    const { game } = await startPvp();
    const waiting = fakes.button({ customId: 'chess:mv:' + game.game_id, userId: '222' });
    await chess.handleButton(waiting);
    assert.match(fakes.payloadOf(waiting, 'reply').content, /Belum giliranmu/);

    const moving = fakes.button({ customId: 'chess:mv:' + game.game_id, userId: '111' });
    await chess.handleButton(moving);
    const modal = fakes.payloadOf(moving, 'showModal');
    assert.equal(modal.data.custom_id, 'chess:mv:' + game.game_id);
  });

  it('resign mengakhiri game dan menonaktifkan tombol', async () => {
    const { game } = await startPvp();
    const resign = fakes.button({ customId: 'chess:rs:' + game.game_id, userId: '222' });
    await chess.handleButton(resign);
    const payload = fakes.payloadOf(resign, 'update');
    assert.match(payload.embeds[0].data.description, /menang/);
    assert.equal(database.getGame(game.game_id).status, 'finished');
    const moveButton = payload.components[0].toJSON().components.find(component => component.custom_id.startsWith('chess:mv:'));
    assert.equal(moveButton.disabled, true);
  });

  it('draw ditawarkan lalu diterima lawan', async () => {
    const { game } = await startPvp();
    const offer = fakes.button({ customId: 'chess:dr:' + game.game_id, userId: '111' });
    await chess.handleButton(offer);
    const offerPayload = fakes.payloadOf(offer, 'update');
    assert.ok(fakes.customIds(offerPayload).includes('chess:da:' + game.game_id));

    const accept = fakes.button({ customId: 'chess:da:' + game.game_id, userId: '222' });
    await chess.handleButton(accept);
    const payload = fakes.payloadOf(accept, 'update');
    assert.match(payload.embeds[0].data.description, /Draw/);
    assert.equal(database.getGame(game.game_id).result, 'draw');
  });

  it('menyediakan tombol Copy FEN dengan FEN terbaru', async () => {
    const { game } = await startPvp();
    await chess.handleModal(fakes.modal({ customId: 'chess:mv:' + game.game_id, value: 'e2e4', userId: '111' }));

    const copy = fakes.button({ customId: 'chess:fn:' + game.game_id, userId: '222' });
    await chess.handleButton(copy);
    const payload = fakes.payloadOf(copy, 'reply');
    assert.match(payload.content, /giliran Hitam/);
    assert.ok(
      payload.content.includes('`rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1`'),
      'FEN harus dibungkus inline code satu backtick',
    );
    assert.equal(payload.content.includes('```'), false, 'tidak boleh memakai code block');
    assert.equal(payload.flags, MessageFlags.Ephemeral);
  });

  it('menampilkan riwayat langkah secara ephemeral', async () => {
    const { game } = await startPvp();
    await chess.handleModal(fakes.modal({ customId: 'chess:mv:' + game.game_id, value: 'e2e4', userId: '111' }));

    const history = fakes.button({ customId: 'chess:hi:' + game.game_id, userId: '111' });
    await chess.handleButton(history);
    const payload = fakes.payloadOf(history, 'reply');
    assert.match(payload.embeds[0].data.description, /e4/);

    const nextPage = fakes.button({ customId: 'chess:hp:' + game.game_id + ':0', userId: '111' });
    await chess.handleButton(nextPage);
    assert.ok(fakes.payloadOf(nextPage, 'update'));
  });

  it('menampilkan langkah legal lewat select menu', async () => {
    const { game } = await startPvp();
    const menu = fakes.select({ customId: 'chess:lg:' + game.game_id, values: ['e2'], userId: '111' });
    await chess.handleSelect(menu);
    const payload = fakes.payloadOf(menu, 'reply');
    assert.match(payload.content, /e4/);
    assert.equal(payload.files.length, 1);
  });
});

describe('chess command · kartu profil', () => {
  it('memakai avatar server, bukan avatar global', async () => {
    const member = { displayName: 'Nick', displayAvatarURL: () => 'https://cdn/guild-111.png' };
    const interaction = fakes.chatInput({ subcommand: 'profile', userId: '111' });
    interaction.member = member;

    const unduhan = [];
    const asli = global.fetch;
    global.fetch = async url => { unduhan.push(String(url)); return { ok: false }; };
    try {
      await chess.execute(interaction);
    } finally {
      global.fetch = asli;
    }

    assert.deepEqual(unduhan, [member.displayAvatarURL()]);
    assert.equal(fakes.payloadOf(interaction, 'reply').files[0].name, 'chess-profile.png');
  });
});

describe('chess command · PvE dan statistik', () => {
  it('menolak PvE bila Stockfish tidak tersedia', async () => {
    const previous = process.env.STOCKFISH_PATH;
    process.env.STOCKFISH_PATH = '/tmp/tidak-ada-stockfish';
    try {
      const command = fakes.chatInput({ subcommand: 'ai', userId: '333', options: { difficulty: 'easy', color: 'white' } });
      await chess.execute(command);
      assert.match(fakes.payloadOf(command, 'reply').content, /STOCKFISH_PATH/);
      assert.equal(database.listActiveGames().length, 0);
    } finally {
      if (previous === undefined) delete process.env.STOCKFISH_PATH;
      else process.env.STOCKFISH_PATH = previous;
    }
  });

  it('memulai PvE dan menjalankan langkah Stockfish lebih dulu saat pemain memilih hitam', async t => {
    if (!ai.isAvailable()) return t.skip('Stockfish tidak tersedia di mesin ini');
    const command = fakes.chatInput({ subcommand: 'ai', userId: '333', options: { difficulty: 'easy', color: 'black' } });
    await chess.execute(command);

    const payload = fakes.payloadOf(command, 'reply');
    assert.equal(payload.files.length, 1);
    const game = database.listActiveGames()[0];
    assert.equal(game.mode, 'pve');
    assert.equal(game.black_id, '333');
    assert.equal(manager.parseMoves(database.getGame(game.game_id).moves).length, 1);
    assert.ok(command.calls.some(call => call.name === 'messageEdit'), 'pesan harus diperbarui setelah langkah AI');
  });

  it('menampilkan profil, leaderboard, dan riwayat', async () => {
    await startPvp();
    const resign = fakes.button({ customId: 'chess:rs:' + database.listActiveGames()[0].game_id, userId: '222' });
    await chess.handleButton(resign);

    const profile = fakes.chatInput({ subcommand: 'profile', userId: '111' });
    await chess.execute(profile);
    const profilePayload = fakes.payloadOf(profile, 'reply');
    assert.equal(profilePayload.embeds, undefined, 'profil hanya gambar, tanpa teks');
    assert.equal(profilePayload.files.length, 1);
    assert.equal(profilePayload.files[0].name, 'chess-profile.png');
    assert.equal(profilePayload.files[0].attachment.subarray(1, 4).toString(), 'PNG');

    const leaderboard = fakes.chatInput({ subcommand: 'leaderboard', userId: '111' });
    await chess.execute(leaderboard);
    assert.match(fakes.payloadOf(leaderboard, 'reply').embeds[0].data.title, /Leaderboard/);

    const history = fakes.chatInput({ subcommand: 'history', userId: '111' });
    await chess.execute(history);
    assert.match(fakes.payloadOf(history, 'reply').embeds[0].data.description, /menang/);

    const other = fakes.chatInput({
      subcommand: 'profile',
      userId: '999',
      options: {
        user: { id: '222' },
        members: { user: { displayName: 'Lawan', displayAvatarURL: () => 'https://cdn/guild-222.png' } },
      },
    });
    await chess.execute(other);
    const otherPayload = fakes.payloadOf(other, 'reply');
    assert.equal(otherPayload.files.length, 1, 'profil pemain lain juga dikirim sebagai gambar');
    assert.equal(otherPayload.embeds, undefined);
  });
});
