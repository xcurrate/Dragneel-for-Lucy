// ELO dan leaderboard Dragneel Chess.
//
// Rumus standar: E = 1 / (1 + 10^((Elo lawan - Elo kita) / 400)) dan
// Elo baru = Elo lama + K x (skor nyata - skor harapan). K dan Elo awal ada di
// config.js. Rating hanya disentuh untuk pertandingan PvP yang selesai valid.

const { ELO } = require('./config');
const database = require('./database');

function expectedScore(playerElo, opponentElo) {
  return 1 / (1 + Math.pow(10, (opponentElo - playerElo) / 400));
}

function scoreFor(result, side) {
  if (result === 'draw') return 0.5;
  return result === side ? 1 : 0;
}

function newElo(currentElo, opponentElo, score) {
  const next = currentElo + ELO.kFactor * (score - expectedScore(currentElo, opponentElo));
  return Math.max(100, Math.round(next));
}

// Callback yang dipanggil database.finishGame di dalam transaksi, sehingga Elo
// yang dibaca adalah Elo terkini (bukan salinan lama dari memori).
function ratingUpdates({ white, black, result }) {
  const whiteElo = Number(white.elo);
  const blackElo = Number(black.elo);
  const whiteAfter = newElo(whiteElo, blackElo, scoreFor(result, 'white'));
  const blackAfter = newElo(blackElo, whiteElo, scoreFor(result, 'black'));
  return [
    {
      userId: white.user_id,
      elo: whiteAfter,
      delta: whiteAfter - whiteElo,
      win: result === 'white',
      loss: result === 'black',
      draw: result === 'draw',
    },
    {
      userId: black.user_id,
      elo: blackAfter,
      delta: blackAfter - blackElo,
      win: result === 'black',
      loss: result === 'white',
      draw: result === 'draw',
    },
  ];
}

function winRate(player) {
  const games = Number(player?.games || 0);
  if (!games) return 0;
  return Number(player.wins || 0) / games;
}

function formatWinRate(player) {
  return (winRate(player) * 100).toFixed(1) + '%';
}

function profile(userId) {
  const player = database.getPlayer(userId) || {
    user_id: String(userId), elo: ELO.initial, wins: 0, losses: 0, draws: 0, games: 0,
  };
  return {
    ...player,
    rank: database.rankOf(userId),
    winRate: formatWinRate(player),
    pveGames: database.countGamesForUser(userId, 'pve'),
  };
}

// Hasil 10 pertandingan terakhir dari sudut pandang pemain, dipakai strip
// "forme" di kartu profil. Game yang belum selesai dilewati.
function recentResults(userId, limit = 10) {
  const id = String(userId);
  return database.listGamesForUser(id, limit)
    .filter(game => game.status === 'finished' && game.result)
    .map(game => {
      if (game.result === 'draw') return 'draw';
      const side = String(game.white_id) === id ? 'white' : 'black';
      return game.result === side ? 'win' : 'loss';
    });
}

function leaderboard(limit) {
  return database.leaderboard(limit).map((player, index) => ({
    ...player,
    rank: index + 1,
    winRate: formatWinRate(player),
  }));
}

module.exports = {
  expectedScore,
  scoreFor,
  newElo,
  ratingUpdates,
  winRate,
  formatWinRate,
  profile,
  recentResults,
  leaderboard,
};
