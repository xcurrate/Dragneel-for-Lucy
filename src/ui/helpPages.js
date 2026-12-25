// Halaman detail bantuan utama. Ringkasan tetap di `helpEmbed`; halaman ini
// hanya dibuka lewat select menu agar `d help` tidak membanjiri channel.
const {
  ActionRowBuilder, StringSelectMenuBuilder, StringSelectMenuOptionBuilder,
} = require('discord.js');
const { appEmoji } = require('../services/appEmoji');
const { IDS, scopedCustomId, helpEmbed } = require('./panel');
const { commandHelpEmbed } = require('./commandHelp');

const CATEGORIES = [
  { value: 'overview', label: 'Ringkasan', description: 'Semua kategori', emoji: appEmoji.object('ui_clipboard', '📋') },
  { value: 'boss', label: 'Boss Tracker', description: 'Notifikasi, status, dan panel pribadi', emoji: appEmoji.object('ui_flame', '🐉') },
  { value: 'battle', label: 'Tim & Battle', description: 'Tim kustom dan simulasi', emoji: appEmoji.object('ui_paw', '🐾') },
  { value: 'games', label: 'Game & Dex', description: 'Catur, Family 100, Cepat Tepat, Animal Dex', emoji: appEmoji.object('ui_gamepad', '🎮') },
  { value: 'lucy', label: 'Lucy & Reminder', description: 'Aksi Lucy, leaderboard, reminder', emoji: appEmoji.object('ui_chat', '💬') },
  { value: 'utility', label: 'Utilitas', description: 'Ping, count, bantuan', emoji: appEmoji.object('ui_wrench', '🛠️') },
  { value: 'admin', label: 'Admin', description: 'Pengaturan server', emoji: appEmoji.object('ui_gear', '⚙️') },
];

const PAGES = {
  boss: {
    title: appEmoji.label('ui_flame', 'Boss Tracker — Detail', '🐉'),
    description: 'Pengingat boss Lucy dan pengaturan pribadi.',
    sections: prefix => [
      {
        name: appEmoji.label('ui_user', 'Pengguna — Slash', '👤'),
        value: [
          '`/boss menu` — panel pengaturan pribadi',
          '`/boss notify mode:` — pilih DM, channel, atau keduanya',
          '`/boss warn detik:` — peringatan DM sebelum boss muncul',
          '`/boss on` / `/boss off` — aktifkan/matikan DM pribadi',
          '`/boss status` — cek status tracker & waktu boss berikutnya',
          '`/boss help` — panduan ini',
        ].join('\n'),
      },
      {
        name: appEmoji.label('ui_note', 'Pengguna — Prefix', '📝'),
        value: [
          `\`${prefix} boss menu\` — panel pengaturan pribadi`,
          `\`${prefix} boss notify dm|channel|both\` — pilih mode notifikasi`,
          `\`${prefix} boss warn <detik>\` — peringatan DM (0 = matikan)`,
          `\`${prefix} boss on\` / \`${prefix} boss off\` — aktifkan/matikan DM`,
          `\`${prefix} boss status\` — cek status tracker`,
        ].join('\n'),
      },
      {
        name: appEmoji.label('ui_slider', 'Panel Interaktif', '🎛️'),
        value: [
          '**Dropdown notifikasi** — DM, tanpa DM, atau DM + channel.',
          '**Dropdown peringatan** — atur waktu peringatan DM.',
          '**Tombol DM ON/OFF** — nyalakan atau matikan DM pribadi.',
          `**Tombol bawah** — Status, Bantuan, Admin Help, dan ${appEmoji.emoji('ui_refresh', '🔄')}.`,
        ].join('\n'),
      },
    ],
  },
  battle: {
    title: appEmoji.label('ui_paw', 'Tim & Battle — Detail', '🐾'),
    description: 'Panduan tim kustom dan simulasi battle.',
    sections: prefix => [
      {
        name: appEmoji.label('ui_paw', 'Tim', '🐾'),
        value: [
          `\`${prefix} tm\` — panel tim`,
          `\`${prefix} team help\` — semua perintah tim`,
          `\`${prefix} team add <slot> <hewan|stat> [opsi]\` — isi slot`,
          `\`${prefix} team swap <slot1> <slot2>\` — tukar posisi pet`,
          `\`${prefix} team clear <slot>\` — kosongkan slot`,
        ].join('\n'),
      },
      {
        name: appEmoji.label('chess_swords', 'Simulasi', '⚔️'),
        value: [
          `\`${prefix} sim\` — satu pertarungan`,
          `\`${prefix} sim -m <jumlah>\` — statistik banyak pertarungan`,
          `\`${prefix} sim global\` — melawan semua tim tersimpan`,
          `\`${prefix} sim help\` / \`${prefix} sim global help\` — detail`,
          `\`${prefix} tm auto [tim] [slot=<n>] [lvl<n>|lvl<n>/<m>] [quality=<n>] [runs=<n>] [passives=1-3] vs <lawan>\` — cari senjata + pasif terbaik`,
        ].join('\n'),
      },
      {
        name: appEmoji.label('ui_target', 'Filter & Log', '🎯'),
        value: [
          '`-win`, `-lose`, `-tie` — ulangi sampai hasil cocok',
          '`-log` — simpan log pertarungan (developer)',
        ].join('\n'),
      },
    ],
  },
  games: {
    title: appEmoji.label('ui_gamepad', 'Game & Dex — Detail', '🎮'),
    description: 'Game interaktif dan Animal Dex.',
    sections: prefix => [
      {
        name: appEmoji.label('ui_dice', 'Family 100', '🎲'),
        value: [
          `\`${prefix} f100\` — mulai ronde`,
          `\`${prefix} f100 clue\` — buka satu huruf`,
          `\`${prefix} f100 lb [all]\` — leaderboard`,
          `\`${prefix} f100 help\` — detail`,
        ].join('\n'),
      },
      {
        name: appEmoji.label('ui_calc', 'Cepat Tepat', '🧮'),
        value: [
          `\`${prefix} math\` — mulai ronde`,
          `\`${prefix} math <jumlah>\` — atur jumlah soal`,
          `\`${prefix} math lb [all]\` — leaderboard`,
          `\`${prefix} math help\` — detail`,
        ].join('\n'),
      },
      {
        name: appEmoji.label('ui_book', 'Animal Dex', '📖'),
        value: [
          `\`${prefix} dex <nama>\` — kartu hewan`,
          `\`${prefix} dex <nama> -c\` — tabel stat ringkas`,
          `\`${prefix} dex <nama> <level>\` — stat dihitung di level itu`,
        ].join('\n'),
      },
      {
        name: appEmoji.label('chess_pawn', 'Catur', '♟️'),
        value: [
          `\`${prefix} chess play @lawan [putih|hitam|acak]\` — tantangan PvP`,
          `\`${prefix} chess ai <mudah|sedang|sulit>\` — lawan Stockfish`,
          `\`${prefix} chess move e2e4\` / \`${prefix} chess move Qf5\` · \`${prefix} chess board\` · \`${prefix} chess fen\``,
          `\`${prefix} chess profile|lb|history\``,
        ].join('\n'),
      },
    ],
  },
  lucy: {
    title: appEmoji.label('ui_chat', 'Lucy & Reminder — Detail', '💬'),
    description: 'Aksi Lucy, leaderboard, dan pengingat.',
    sections: prefix => [
      {
        name: appEmoji.label('ui_chat', 'Aksi Lucy', '💬'),
        value: [
          '`lucy pray` / `lpray` • `lucy curse` / `lcurse`',
          '`lucy battle` / `lb` • `lucy hunt` / `lh`',
          `\`${prefix} lreminder\` — atur pengingat aksi Lucy`,
        ].join('\n'),
      },
      {
        name: appEmoji.label('ui_trophy', 'Leaderboard & Chart', '🏆'),
        value: [
          `\`${prefix} top [kategori] [rentang]\` — leaderboard`,
          `\`${prefix} global\` — leaderboard lintas server`,
          `\`${prefix} lcount\` / \`${prefix} lcountall\` — leaderboard Lucy`,
          `\`${prefix} chart [user] [rentang]\` — chart "say Lucy"`,
        ].join('\n'),
      },
      {
        name: appEmoji.label('ui_gift', 'Custom Reminder', '🎁'),
        value: `\`${prefix} reminder help\` — panduan Custom Reminder`,
      },
    ],
  },
  utility: {
    title: appEmoji.label('ui_wrench', 'Utilitas — Detail', '🛠️'),
    description: 'Perintah bantu sehari-hari.',
    sections: prefix => [
      {
        name: appEmoji.label('ui_wrench', 'Perintah', '🛠️'),
        value: [
          `\`${prefix} ping\` — cek latency bot`,
          '`/botinfo` — status lengkap bot (koneksi, statistik, performa, layanan)',
          `\`${prefix} botinfo\` — versi prefix (alias: \`${prefix} bi\`)`,
          `\`${prefix} count\` — counter Lucy`,
          `\`${prefix} snipe [@user] [#channel] [--limit N]\` — siapa yang terakhir men-tag (default: kamu)`,          '/snipe [user] [channel] [jumlah] — padanan slash command',
          `\`${prefix} hbcalc\` — kalkulator HuntBot (MAX ALL/target)`,
          `\`${prefix} bjhint\` — hint blackjack Lucy (khusus developer)`,
          `\`${prefix} mhint\` — hint mines 3x3 Lucy (khusus developer)`,
          `\`${prefix} dbgmsg\` — rekam pesan & edit ke file debug (khusus developer)`,
          `\`${prefix}quest\` — panel Quest Helper channel`,
          `\`${prefix} s\` / \`${prefix} settings\` — ringkasan pengaturan server`,
          `\`${prefix} s count on|off\` — sakelar counter Lucy (admin/developer)`,
          `\`${prefix} s <aksi> set text <teks>\` — pengingat default server (admin/pemilik)`,
          `\`${prefix} s <aksi> reset\` — kembalikan pengingat ke bawaan`,
          `\`${prefix} prefix [nilai]\` — lihat/ubah prefix server (admin)`,
          '/prefix [nilai] — padanan slash command (admin)',
          `\`${prefix} vcstatus <teks|kunci|lepas|hapus>\` — status channel voice (admin)`,
          '/vcstatus mode:kunci teks:<teks> — padanan slash command (admin)',
          `\`${prefix} help\` — panduan ini (alias: \`${prefix}\`)`,
          `\`${prefix} donasi\` — cara mendukung Dragneel`,
          `\`${prefix} dex <nama>\` — Animal Dex`,
        ].join('\n'),
      },
    ],
  },
  admin: {
    title: appEmoji.label('ui_gear', 'Admin — Detail', '⚙️'),
    description: 'Khusus moderator dengan izin Manage Server atau administrator.',
    sections: prefix => [
      {
        name: appEmoji.label('ui_gear', 'Slash Command', '⚙️'),
        value: [
          '`/boss setup channel:#channel role:@role` — atur channel & role',
          '`/boss server-on` / `/boss server-off` — tracker server',
          '`/prefix` — lihat/ubah prefix',
          '`/boss admin-help` — panduan moderator',
        ].join('\n'),
      },
      {
        name: appEmoji.label('ui_gear', 'Prefix Command', '⚙️'),
        value: [
          `\`${prefix} boss setup #channel @role\` — atur channel & role`,
          `\`${prefix} boss server on\` / \`${prefix} boss server off\` — tracker server`,
          `\`${prefix} prefix [nilai]\` — lihat/ubah prefix`,
          `\`${prefix} vcstatus [#channel] <teks|kunci|lepas|hapus>\` — status channel voice`,
          `\`${prefix} vcstatus kunci <teks>\` — status dijaga otomatis walau diubah bot lain`,
          '/vcstatus mode:kunci|lepas teks:<teks> [channel:#channel] — padanan slash command',
          `\`${prefix} boss admin-help\` — panduan moderator`,
          `\`${prefix} steal emoji <emoji> [emoji...]\` — panel emoji, simpan/download (developer)`,
          `\`${prefix} steal sticker <id> [id...]\` — panel sticker, simpan/download (developer)`,
          '`/steal emoji emoji:<token>` — panel emoji, simpan/download (developer)',
          '`/steal sticker sticker:<id>` — panel sticker, simpan/download (developer)',
        ].join('\n'),
      },
      {
        name: appEmoji.label('ui_wrench', 'Pengaturan Server', '🛠️'),
        value: [
          `\`${prefix} s\` / \`${prefix} settings\` — ringkasan pengaturan`,
          `\`${prefix} s count on|off\` — sakelar counter Lucy`,
          `\`${prefix} s <aksi> set text <teks>\` — pengingat default server`,
          `\`${prefix} s <aksi> reset\` — kembalikan ke bawaan`,
        ].join('\n'),
      },
    ],
  },
};

function categories(isAdmin = false) {
  return CATEGORIES.filter(category => category.value !== 'admin' || isAdmin);
}

function helpCategoryRow(userId, { isAdmin = false, selected = null } = {}) {
  const menu = new StringSelectMenuBuilder()
    .setCustomId(scopedCustomId(IDS.helpCategory, userId))
    .setPlaceholder('Pilih kategori bantuan...')
    .setMinValues(1)
    .setMaxValues(1)
    .addOptions(categories(isAdmin).map(category => {
      const option = new StringSelectMenuOptionBuilder()
        .setLabel(category.label)
        .setValue(category.value)
        .setDescription(category.description)
        .setEmoji(category.emoji);
      if (category.value === selected) option.setDefault(true);
      return option;
    }));
  return new ActionRowBuilder().addComponents(menu);
}

function helpCategoryEmbed(prefix, category, { isAdmin = false } = {}) {
  const page = PAGES[category];
  if (!page || (category === 'admin' && !isAdmin)) return helpEmbed(prefix, { isAdmin });
  return commandHelpEmbed({
    title: page.title,
    description: page.description,
    sections: page.sections(prefix),
  });
}

module.exports = {
  CATEGORIES, helpCategoryRow, helpCategoryEmbed,
};
