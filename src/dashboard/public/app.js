const $ = id => document.getElementById(id);
let guildId = null;
let allGuilds = [];
let latestLogId = 0;
let logRows = [];
let dashboardToken = sessionStorage.getItem('lucy-dashboard-token') || '';

async function api(path, options = {}) {
  const response = await fetch(path, { credentials: 'same-origin', ...options, headers: { 'Content-Type': 'application/json', ...(dashboardToken ? { Authorization: 'Bearer ' + dashboardToken } : {}), ...(options.headers || {}) } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) { const error = new Error(data.error || 'Request gagal (' + response.status + ')'); error.status = response.status; throw error; }
  return data;
}
function setStatus(message, bad = false) {
  $('save-status').textContent = message;
  $('save-status').style.color = bad ? '#ff7777' : '';
}
function populateGuildSelect(filter = '') {
  const select = $('guild-select');
  if (!select) return '';
  const current = select.value;
  const query = String(filter || '').trim().toLowerCase();
  const matches = allGuilds.filter(guild =>
    !query
    || String(guild.name || '').toLowerCase().includes(query)
    || String(guild.id || '').includes(query));
  select.replaceChildren();
  for (const guild of matches) select.add(new Option(guild.name, guild.id));
  const empty = $('guild-search-empty');
  if (empty) empty.hidden = matches.length > 0;
  if (current && matches.some(guild => guild.id === current)) select.value = current;
  return select.value;
}

function selectOptions(select, rows, placeholder, selected) {
  if (!select) return;
  select._allOptions = (rows || []).map(row => ({ id: String(row.id), name: String(row.name) }));
  select._placeholder = placeholder;
  select.replaceChildren(new Option(placeholder, ''));
  for (const row of select._allOptions) select.add(new Option(row.name, row.id));
  select.value = selected || '';
  if (select._channelSearch) select._channelSearch.value = '';
}

const CHANNEL_SEARCH_IDS = [
  'channel-id',
  'lucy-target-channel',
  'family100-channel',
  'reward-channel',
  'rep-channel-id',
  'lucy-blacklisted-channels',
  'auto-delete-channels',
  'message-debug-channels',
];

function filterChannelSelect(select, query) {
  const all = select._allOptions || [];
  if (!all.length) return;
  const text = String(query || '').trim().toLowerCase();
  const selected = new Set([...select.selectedOptions].map(option => option.value));
  const matches = all.filter(row =>
    !text
    || row.name.toLowerCase().includes(text)
    || row.id.includes(text)
    || selected.has(row.id));
  select.replaceChildren();
  if (select._placeholder != null && !select.multiple) select.add(new Option(select._placeholder, ''));
  for (const row of matches) select.add(new Option(row.name, row.id));
  if (select.multiple) {
    for (const option of select.options) option.selected = selected.has(option.value);
  } else {
    const current = [...selected][0];
    select.value = matches.some(row => row.id === current) ? current : '';
  }
}

function setupChannelSearch() {
  for (const id of CHANNEL_SEARCH_IDS) {
    const select = $(id);
    if (!select || select._channelSearch) continue;
    const input = document.createElement('input');
    input.type = 'search';
    input.className = 'channel-search';
    input.placeholder = 'Cari channel…';
    input.setAttribute('aria-label', 'Cari channel untuk ' + id);
    input.addEventListener('input', () => filterChannelSelect(select, input.value));
    select.insertAdjacentElement('beforebegin', input);
    select._channelSearch = input;
  }
}

setupChannelSearch();
function renderSettings(settings) {
  $('boss-enabled').checked = settings.enabled;
  $('family100-enabled').checked = settings.family100?.enabled !== false;
  $('family100-channel').value = settings.family100?.channelId || '';
  $('family100-duration').value = Number(settings.family100?.durationSeconds || 0);
  $('lucy-counter-enabled').checked = Boolean(settings.lucyCounter?.enabled);
  $('lucy-target-enabled').checked = Boolean(settings.lucyCounter?.targetEnabled);
  $('lucy-target-goal').value = Number(settings.lucyCounter?.targetGoal || 0);
  $('lucy-target-channel').value = settings.lucyCounter?.targetChannelId || '';
  $('lucy-target-message').value = settings.lucyCounter?.targetMessage || '🎉 Target Lucy tercapai!';
  $('lucy-target-start').value = settings.lucyCounter?.targetStartTime || '12:00';
  $('lucy-target-stop').value = settings.lucyCounter?.targetStopTime || '10:00';
  const blacklistedChannels = new Set(settings.lucyCounter?.blacklistedChannelIds || []);
  for (const option of $('lucy-blacklisted-channels').options) option.selected = blacklistedChannels.has(option.value);
  $('channel-id').value = settings.channelId || '';
  $('role-id').value = settings.roleId || '';
  $('prefix').value = settings.prefix || 'd';
  $('next-boss').textContent = settings.lastBossTimestamp ? new Date(settings.lastBossTimestamp * 1000).toLocaleString('id-ID') : 'Belum terdeteksi';
  const rep = settings.autoThreadRep;
  $('rep-enabled').checked = rep.enabled;
  $('rep-channel-id').value = rep.channelId || '';
  $('rep-target').value = rep.targetUserId;
  $('rep-amount').value = rep.amount;
  $('thread-prefix').value = rep.threadNamePrefix;
  $('archive-duration').value = String(rep.autoArchiveDuration);
  $('boss-state').textContent = settings.enabled ? 'Aktif' : 'Nonaktif';
  $('boss-detail').textContent = settings.channelId ? 'Channel telah dipilih' : 'Channel belum dikonfigurasi';
  $('rep-state').textContent = rep.enabled ? 'Aktif' : 'Nonaktif';
  $('rep-detail').textContent = rep.channelId ? 'Channel: ' + ($('rep-channel-id').selectedOptions[0]?.textContent || rep.channelId) : 'Channel belum dipilih';
  const ad = settings.autoDelete || {};
  $('auto-delete-enabled').checked = Boolean(ad.enabled);
  const adChannels = new Set(ad.channelIds || []);
  for (const option of $('auto-delete-channels').options) option.selected = adChannels.has(option.value);
  $('auto-delete-from').value = ad.from || 'all';
  $('auto-delete-match').value = ad.match || 'contains';
  $('auto-delete-keywords').value = (ad.keywords || []).join('\n');
  $('auto-delete-delay').value = Number(ad.delaySeconds || 0);
  $('auto-delete-ignore-commands').checked = ad.ignoreCommands !== false;
  $('auto-delete-bot-mode').value = ad.botMode || 'off';
  $('auto-delete-bot-ids').value = (ad.botIds || []).join('\n');
  $('auto-delete-keep-ids').value = (ad.keepIds || []).join('\n');
  $('auto-delete-keep-keywords').value = (ad.keepKeywords || []).join('\n');
  $('auto-delete-keep-bot-ids').value = (ad.keepBotIds || []).join('\n');
  $('auto-delete-keep-match').value = ad.keepMatch || 'contains';
}
function setDonationStatus(message, bad = false) {
  const box = $('donation-status');
  box.textContent = message || '';
  box.style.color = bad ? '#ff7777' : '';
}
function renderDonation(settings) {
  $('donation-enabled').checked = Boolean(settings.enabled);
  $('donation-title').value = settings.title || '';
  $('donation-description').value = settings.description || '';
  $('donation-saweria').value = settings.links?.saweria || '';
  $('donation-trakteer').value = settings.links?.trakteer || '';
  $('donation-kofi').value = settings.links?.kofi || '';
  $('donation-paypal').value = settings.links?.paypal || '';
  $('donation-qris').value = settings.links?.qris || '';
  $('donation-qris-image').value = settings.qrisImageUrl || '';
  $('donation-goal').value = Number(settings.goal || 0);
  $('donation-collected').value = Number(settings.collected || 0);
  $('donation-donors').value = (settings.donors || []).join('\n');
}
function collectDonation() {
  return {
    enabled: $('donation-enabled').checked,
    title: $('donation-title').value.trim(),
    description: $('donation-description').value.trim(),
    links: {
      saweria: $('donation-saweria').value.trim(),
      trakteer: $('donation-trakteer').value.trim(),
      kofi: $('donation-kofi').value.trim(),
      paypal: $('donation-paypal').value.trim(),
      qris: $('donation-qris').value.trim()
    },
    qrisImageUrl: $('donation-qris-image').value.trim(),
    goal: Number($('donation-goal').value || 0),
    collected: Number($('donation-collected').value || 0),
    donors: $('donation-donors').value.split(/[\s,]+/).map(id => id.trim()).filter(Boolean)
  };
}
async function saveDonation() {
  $('donation-save').disabled = true;
  try {
    const data = await api('/api/donation', { method: 'PUT', body: JSON.stringify({ settings: collectDonation() }) });
    renderDonation(data.settings);
    setDonationStatus('Pengaturan donasi global tersimpan.');
  } catch (error) {
    setDonationStatus(error.message, true);
  } finally {
    $('donation-save').disabled = false;
  }
}
async function loadDonation() {
  setDonationStatus('Memuat pengaturan donasi…');
  try {
    const data = await api('/api/donation');
    renderDonation(data.settings);
    setDonationStatus('');
  } catch (error) {
    setDonationStatus(error.message, true);
  }
}
function renderBossRewards(settings) {
  $('reward-enabled').checked = Boolean(settings.enabled);
  $('reward-channel').value = settings.channelId || '';
  $('reward-role').value = settings.roleId || '';
  const targets = settings.targets || {};
  $('reward-ws').value = targets.weapon_shards?.target ?? '';
  $('reward-wc').value = targets.weapon_crate?.target ?? '';
  $('reward-bc').value = targets.boss_crate?.target ?? '';
  $('reward-flb').value = targets.fabled_lootbox?.target ?? '';
  $('reward-xp').value = targets.experience?.target ?? '';
}
function collectBossRewards() {
  return {
    enabled: $('reward-enabled').checked,
    channelId: $('reward-channel').value,
    roleId: $('reward-role').value,
    targets: {
      weapon_shards: $('reward-ws').value,
      weapon_crate: $('reward-wc').value,
      boss_crate: $('reward-bc').value,
      fabled_lootbox: $('reward-flb').value,
      experience: $('reward-xp').value
    }
  };
}
async function saveBossRewards() {
  if (!guildId) return;
  $('reward-save').disabled = true;
  try {
    const data = await api('/api/boss-rewards', { method: 'PUT', body: JSON.stringify({ guildId, settings: collectBossRewards() }) });
    renderBossRewards(data.settings);
    setStatus('Pengaturan Boss Reward Reminder tersimpan.');
  } catch (error) {
    setStatus(error.message, true);
  } finally {
    $('reward-save').disabled = false;
  }
}
let noteRows = [];
let editingNoteId = null;

function setNoteStatus(message, bad = false) {
  const box = $('note-status');
  box.textContent = message || '';
  box.classList.toggle('bad', Boolean(bad));
}

function noteTime(value) {
  return new Date(value).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
}

function renderNotes() {
  const list = $('note-list');
  list.replaceChildren();
  $('note-count').textContent = String(noteRows.length);
  if (!noteRows.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-log';
    empty.textContent = 'Belum ada note untuk server ini.';
    list.append(empty);
    return;
  }
  for (const note of noteRows) {
    const item = document.createElement('div');
    item.className = 'note-item' + (note.id === editingNoteId ? ' editing' : '');
    const head = document.createElement('div'); head.className = 'note-head';
    const title = document.createElement('div'); title.className = 'note-title';
    title.textContent = note.title || '(tanpa judul)';
    const actions = document.createElement('div'); actions.className = 'note-item-actions';
    const edit = document.createElement('button'); edit.type = 'button'; edit.textContent = 'Edit';
    edit.addEventListener('click', () => startEditNote(note.id));
    const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = 'Hapus';
    remove.className = 'danger';
    remove.addEventListener('click', () => removeNote(note.id));
    actions.append(edit, remove);
    head.append(title, actions);
    item.append(head);
    if (note.body) {
      const body = document.createElement('div'); body.className = 'note-body'; body.textContent = note.body;
      item.append(body);
    }
    const meta = document.createElement('div'); meta.className = 'note-meta';
    meta.textContent = 'Dibuat ' + noteTime(note.createdAt) + ' • Diperbarui ' + noteTime(note.updatedAt);
    item.append(meta);
    list.append(item);
  }
}

function resetNoteForm() {
  editingNoteId = null;
  $('note-title').value = '';
  $('note-body').value = '';
  $('note-save').firstChild.textContent = 'Tambah note ';
  $('note-cancel').classList.add('hidden');
  renderNotes();
}

function startEditNote(id) {
  const note = noteRows.find(row => row.id === id);
  if (!note) return;
  editingNoteId = id;
  $('note-title').value = note.title || '';
  $('note-body').value = note.body || '';
  $('note-save').firstChild.textContent = 'Simpan perubahan ';
  $('note-cancel').classList.remove('hidden');
  setNoteStatus('Mengedit note. Perubahan belum disimpan.');
  renderNotes();
  $('note-title').focus();
}

async function saveNote() {
  if (!guildId) return;
  const title = $('note-title').value.trim();
  const body = $('note-body').value.trim();
  if (!title && !body) return setNoteStatus('Judul atau isi note wajib diisi.', true);
  $('note-save').disabled = true;
  try {
    const editing = editingNoteId;
    const payload = { guildId, id: editing, title, body };
    const data = await api('/api/notes', { method: editing ? 'PUT' : 'POST', body: JSON.stringify(payload) });
    if (editing) noteRows = noteRows.map(row => (row.id === editing ? data.note : row));
    else noteRows = [data.note, ...noteRows];
    resetNoteForm();
    setNoteStatus(editing ? 'Note diperbarui.' : 'Note ditambahkan.');
  } catch (error) {
    setNoteStatus(error.message, true);
  } finally {
    $('note-save').disabled = false;
  }
}

async function removeNote(id) {
  if (!guildId) return;
  if (!window.confirm('Hapus note ini?')) return;
  try {
    await api('/api/notes', { method: 'DELETE', body: JSON.stringify({ guildId, id }) });
    noteRows = noteRows.filter(row => row.id !== id);
    if (editingNoteId === id) resetNoteForm();
    else renderNotes();
    setNoteStatus('Note dihapus.');
  } catch (error) {
    setNoteStatus(error.message, true);
  }
}

async function loadNotes() {
  setNoteStatus('Memuat note…');
  try {
    const data = await api('/api/notes?guildId=' + encodeURIComponent(guildId));
    noteRows = data.notes || [];
    resetNoteForm();
    setNoteStatus('');
  } catch (error) {
    noteRows = [];
    renderNotes();
    setNoteStatus(error.message, true);
  }
}

async function loadFamily100Board() {
  const body = $('family100-board').querySelector('tbody');
  if (!guildId) return;
  const scope = $('family100-scope').value;
  try {
    const data = await api('/api/family100/leaderboard?guildId=' + encodeURIComponent(guildId) + '&scope=' + scope);
    const rows = data.rows || [];
    body.replaceChildren();
    if (!rows.length) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 3; td.className = 'muted'; td.textContent = 'Belum ada poin tercatat.';
      tr.appendChild(td); body.appendChild(tr);
      return;
    }
    rows.forEach((row, index) => {
      const tr = document.createElement('tr');
      const rank = document.createElement('td'); rank.textContent = String(index + 1);
      const name = document.createElement('td'); name.textContent = row.name || 'Pemain';
      const points = document.createElement('td'); points.textContent = Number(row.points || 0).toLocaleString('id-ID');
      tr.append(rank, name, points); body.appendChild(tr);
    });
  } catch (error) {
    body.replaceChildren();
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 3; td.className = 'muted'; td.textContent = error.message;
    tr.appendChild(td); body.appendChild(tr);
  }
}

function formatRelativeTime(iso) {
  if (!iso) return '—';
  const time = new Date(iso).getTime();
  if (!Number.isFinite(time)) return '—';
  const diff = Math.max(0, Date.now() - time);
  if (diff < 60000) return 'baru saja';
  const minutes = Math.floor(diff / 60000);
  if (minutes < 60) return minutes + ' mnt lalu';
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours + ' jam lalu';
  return Math.floor(hours / 24) + ' hari lalu';
}

function renderMessageDebugSettings(settings = {}) {
  $('message-debug-enabled').checked = Boolean(settings.enabled);
  $('message-debug-targets').value = (settings.targets || []).join('\n');
  $('message-debug-format').value = settings.format || 'json';
  $('message-debug-limit').value = Number(settings.limit || 200);
  const selected = new Set(settings.channels || []);
  for (const option of $('message-debug-channels').options) option.selected = selected.has(option.value);
}

// Angka besar di panel = jumlah pesan unik yang berhasil direkam, jadi
// kelihatan langsung berapa pesan yang sudah ter-debug tanpa mengunduh file.
function renderMessageDebugStats(stats = {}) {
  const records = Number(stats.total || 0);
  const unique = Number(stats.uniqueMessages ?? records);
  const byEvent = stats.byEvent || {};
  const channels = Array.isArray(stats.channels) ? stats.channels : [];
  const lastCapturedAt = stats.lastCapturedAt || null;

  $('message-debug-count').textContent = String(unique);
  $('message-debug-total').textContent = String(unique);
  $('message-debug-records').textContent = String(records);
  $('message-debug-records-note').textContent =
    'create ' + Number(byEvent.create || 0)
    + ' · update ' + Number(byEvent.update || 0)
    + ' · delete ' + Number(byEvent.delete || 0);
  $('message-debug-channel-count').textContent = String(channels.length);
  $('message-debug-channel-note').textContent = channels.length
    ? channels.map(item => item.count + '×').join(' · ')
    : 'channel terpantau';
  $('message-debug-last').textContent = formatRelativeTime(lastCapturedAt);
  $('message-debug-last-note').textContent = lastCapturedAt
    ? new Date(lastCapturedAt).toLocaleTimeString('id-ID')
    : 'belum ada rekaman';

  let note = 'menunggu pesan…';
  if (unique > 0) note = records + ' rekaman' + (stats.full ? ' · batas tercapai' : '');
  else if (!stats.enabled) note = 'debug nonaktif';
  else if (Number(stats.filteredOut) > 0) note = Number(stats.filteredOut) + ' pesan tidak cocok filter';
  $('message-debug-total-note').textContent = note;
}

function renderMessageDebug(data) {
  renderMessageDebugSettings(data.settings || {});
  renderMessageDebugStats(data.stats || { total: Number(data.recordCount || 0) });
  $('message-debug-message').textContent = '';
}

// Panel ini tidak perlu memuat ulang seluruh halaman untuk melihat hitungan
// bertambah, jadi angkanya dipantau lewat endpoint ringan.
async function pollMessageDebugStats() {
  if (!guildId || document.visibilityState !== 'visible') return;
  try {
    renderMessageDebugStats(await api('/api/message-debug/stats?guildId=' + encodeURIComponent(guildId)));
  } catch {
    // Biarkan angka terakhir tetap tampil; status error sudah terlihat di panel log.
  }
}
function messageDebugStatus(text, bad = false) {
  const box = $('message-debug-message');
  box.textContent = text || '';
  box.style.color = bad ? '#ff7777' : '';
}
function collectMessageDebug() {
  return {
    enabled: $('message-debug-enabled').checked,
    targets: $('message-debug-targets').value.split(/[\s,]+/).map(value => value.trim()).filter(Boolean),
    channels: [...$('message-debug-channels').selectedOptions].map(option => option.value).filter(Boolean),
    format: $('message-debug-format').value,
    limit: Number($('message-debug-limit').value || 200),
  };
}
async function loadMessageDebug() {
  if (!guildId) return;
  const data = await api('/api/message-debug?guildId=' + encodeURIComponent(guildId));
  selectOptions($('message-debug-channels'), data.channels || [], 'Semua channel', '');
  renderMessageDebug(data);
}
async function saveMessageDebug() {
  if (!guildId) return;
  const button = $('message-debug-save');
  button.disabled = true;
  try {
    const data = await api('/api/message-debug', {
      method: 'PUT',
      body: JSON.stringify({ guildId, settings: collectMessageDebug() }),
    });
    renderMessageDebugSettings(data.settings);
    messageDebugStatus('Pengaturan debug tersimpan.');
    pollMessageDebugStats();
  } catch (error) {
    messageDebugStatus(error.message, true);
  } finally {
    button.disabled = false;
  }
}
async function downloadMessageDebug(format) {
  if (!guildId) return;
  const limit = Number($('message-debug-limit').value || 200);
  const response = await fetch('/api/message-debug/dump?guildId=' + encodeURIComponent(guildId)
    + '&format=' + encodeURIComponent(format) + '&limit=' + encodeURIComponent(limit), {
    credentials: 'same-origin',
    headers: { Authorization: 'Bearer ' + dashboardToken },
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || 'Gagal mengunduh file debug.');
  }
  const blob = await response.blob();
  const disposition = response.headers.get('Content-Disposition') || '';
  const filename = /filename="([^"]+)"/i.exec(disposition)?.[1] || `message-debug.${format}`;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
async function clearMessageDebug() {
  if (!guildId) return;
  await api('/api/message-debug', { method: 'DELETE', body: JSON.stringify({ guildId }) });
  await loadMessageDebug();
  messageDebugStatus('Record debug dihapus.');
}

async function loadGuild(id) {
  guildId = id;
  setStatus('Memuat konfigurasi…');
  const data = await api('/api/settings?guildId=' + encodeURIComponent(id));
  selectOptions($('channel-id'), data.channels, 'Pilih channel teks', data.settings.channelId);

  selectOptions($('rep-channel-id'), data.channels, 'Pilih channel Auto Thread Rep', data.settings.autoThreadRep.channelId);
  selectOptions($('auto-delete-channels'), data.channels, 'Pilih channel target', '');
  selectOptions($('family100-channel'), data.channels, 'Semua channel (default)', data.settings.family100?.channelId);
  selectOptions($('lucy-target-channel'), data.channels, 'Pilih channel laporan target', data.settings.lucyCounter?.targetChannelId);
  selectOptions($('lucy-blacklisted-channels'), data.channels, 'Pilih channel untuk di-blacklist', '');
  selectOptions($('role-id'), data.roles, 'Pilih role', data.settings.roleId);
  selectOptions($('reward-channel'), data.channels, 'Pilih channel reward', data.bossRewards?.channelId);
  selectOptions($('reward-role'), data.roles, 'Pilih role reward', data.bossRewards?.roleId);
  renderSettings(data.settings);
  renderBossRewards(data.bossRewards || {});
  await loadMessageDebug();
  await loadNotes();
  await loadFamily100Board();
  setStatus('Konfigurasi dimuat. Perubahan belum disimpan.');
}
function collectSettings() {
  return {
    enabled: $('boss-enabled').checked,
    family100: {
      enabled: $('family100-enabled').checked,
      channelId: $('family100-channel').value,
      durationSeconds: Number($('family100-duration').value || 0)
    },
    lucyCounter: {
      enabled: $('lucy-counter-enabled').checked,
      targetEnabled: $('lucy-target-enabled').checked,
      targetGoal: Number($('lucy-target-goal').value || 0),
      targetMessage: $('lucy-target-message').value.trim(),
      targetChannelId: $('lucy-target-channel').value,
      targetStartTime: $('lucy-target-start').value,
      targetStopTime: $('lucy-target-stop').value,
      blacklistedChannelIds: [...$('lucy-blacklisted-channels').selectedOptions].map(option => option.value),
    },
    channelId: $('channel-id').value,
    roleId: $('role-id').value,
    prefix: $('prefix').value.toLowerCase(),
    autoThreadRep: {
      enabled: $('rep-enabled').checked,
      channelId: $('rep-channel-id').value,
      targetUserId: $('rep-target').value.trim(),
      amount: $('rep-amount').value.trim(),
      threadNamePrefix: $('thread-prefix').value.trim(),
      autoArchiveDuration: Number($('archive-duration').value)
    },
    autoDelete: {
      enabled: $('auto-delete-enabled').checked,
      channelIds: [...$('auto-delete-channels').selectedOptions].map(option => option.value).filter(Boolean),
      from: $('auto-delete-from').value,
      match: $('auto-delete-match').value,
      keywords: $('auto-delete-keywords').value.split(/[\r\n,]+/).map(item => item.trim()).filter(Boolean),
      delaySeconds: Number($('auto-delete-delay').value || 0),
      ignoreCommands: $('auto-delete-ignore-commands').checked,
      botMode: $('auto-delete-bot-mode').value,
      botIds: $('auto-delete-bot-ids').value.split(/[\s,]+/).map(item => item.trim()).filter(Boolean),
      keepIds: $('auto-delete-keep-ids').value.split(/[\s,]+/).map(item => {
        const link = /\/channels\/\d{17,20}\/\d{17,20}\/(\d{17,20})/.exec(item);
        const raw = /^\d{17,20}$/.exec(item);
        return link ? link[1] : raw ? raw[1] : '';
      }).filter(Boolean),
      keepKeywords: $('auto-delete-keep-keywords').value.split(/[\r\n,]+/).map(item => item.trim()).filter(Boolean),
      keepBotIds: $('auto-delete-keep-bot-ids').value.split(/[\s,]+/).map(item => item.trim()).filter(Boolean),
      keepMatch: $('auto-delete-keep-match').value
    }
  };
}
async function saveSettings() {
  if (!guildId) return;
  $('save').disabled = true;
  try {
    const data = await api('/api/settings', { method: 'PUT', body: JSON.stringify({ guildId, settings: collectSettings() }) });
    renderSettings(data.settings);
    setStatus('Tersimpan ke server Discord.');
  } catch (error) {
    setStatus(error.message, true);
  } finally {
    $('save').disabled = false;
  }
}
function renderLogs() {
  const box = $('log-box');
  box.replaceChildren();
  if (!logRows.length) {
    const empty = document.createElement('div'); empty.className = 'empty-log'; empty.textContent = 'Belum ada log runtime.'; box.append(empty);
  } else {
    for (const entry of logRows.slice(-250)) {
      const row = document.createElement('div'); row.className = 'log-row';
      const time = document.createElement('span'); time.className = 'log-time'; time.textContent = new Date(entry.time).toLocaleTimeString('id-ID');
      const level = document.createElement('span'); level.className = 'log-level ' + entry.level; level.textContent = entry.level;
      const message = document.createElement('span'); message.className = 'log-message'; message.textContent = entry.message;
      row.append(time, level, message); box.append(row);
    }
    box.scrollTop = box.scrollHeight;
  }
  $('log-count').textContent = logRows.length + ' entries';
}
async function pollLogs() {
  try {
    const data = await api('/api/logs?after=' + latestLogId);
    if (data.logs.length) {
      logRows.push(...data.logs); logRows = logRows.slice(-250);
      latestLogId = data.latestId; renderLogs();
    }
  } catch {}
}
async function openDashboard(token) {
  const submit = $('token-submit');
  const errorBox = $('login-error');
  submit.disabled = true;
  errorBox.textContent = 'Memverifikasi token…';
  dashboardToken = token.trim();
  try {
    const data = await api('/api/me');
    sessionStorage.setItem('lucy-dashboard-token', dashboardToken);
    $('token-view').classList.add('hidden');
    $('app-view').classList.remove('hidden');
    $('user-name').textContent = 'Developer';
    if (!data.guilds.length) {
      setStatus('Bot belum tergabung di server mana pun.', true);
      return;
    }
    allGuilds = data.guilds;
    const select = $('guild-select');
    populateGuildSelect();
    const search = $('guild-search');
    if (search) {
      search.value = '';
      search.oninput = () => {
        const before = select.value;
        const after = populateGuildSelect(search.value);
        if (after && after !== before) loadGuild(after).catch(e => setStatus(e.message, true));
      };
    }
    await loadGuild(select.value);
    await loadDonation();
    select.addEventListener('change', () => loadGuild(select.value).catch(e => setStatus(e.message, true)));
    pollLogs(); setInterval(pollLogs, 2500);
    pollMessageDebugStats(); setInterval(pollMessageDebugStats, 5000);
  } catch (error) {
    dashboardToken = '';
    sessionStorage.removeItem('lucy-dashboard-token');
    errorBox.textContent = error.status === 401
      ? 'Token tidak cocok. Periksa kembali DASHBOARD_TOKEN di Pterodactyl, lalu coba lagi.'
      : error.message;
    $('dashboard-token').focus();
  } finally {
    submit.disabled = false;
  }
}
$('token-form').addEventListener('submit', event => {
  event.preventDefault();
  const value = $('dashboard-token').value;
  if (!value.trim()) {
    $('login-error').textContent = 'Token wajib diisi.';
    return;
  }
  openDashboard(value);
});
async function boot() {
  if (dashboardToken) {
    $('dashboard-token').value = dashboardToken;
    await openDashboard(dashboardToken);
  }
}
$('save').addEventListener('click', saveSettings);
$('reward-save').addEventListener('click', saveBossRewards);
$('donation-save').addEventListener('click', saveDonation);
$('note-save').addEventListener('click', saveNote);
$('note-cancel').addEventListener('click', () => { resetNoteForm(); setNoteStatus(''); });
$('clear-logs').addEventListener('click', () => { logRows = []; renderLogs(); });
$('message-debug-save').addEventListener('click', saveMessageDebug);
$('message-debug-download-json').addEventListener('click', () => downloadMessageDebug('json').catch(error => messageDebugStatus(error.message, true)));
$('message-debug-download-txt').addEventListener('click', () => downloadMessageDebug('txt').catch(error => messageDebugStatus(error.message, true)));
$('message-debug-clear').addEventListener('click', () => clearMessageDebug().catch(error => messageDebugStatus(error.message, true)));
$('family100-scope').addEventListener('change', () => loadFamily100Board());
boot();


// Sidebar: hamburger toggle (collapse di desktop, drawer di mobile).
const sidebarToggle = $('sidebar-toggle');
const sidebarOverlay = $('sidebar-overlay');
const shellEl = document.querySelector('.shell');
const mobileSidebar = window.matchMedia('(max-width: 900px)');

function syncSidebarA11y() {
  if (!sidebarToggle || !shellEl) return;
  const expanded = mobileSidebar.matches
    ? shellEl.classList.contains('sidebar-open')
    : !shellEl.classList.contains('sidebar-collapsed');
  sidebarToggle.setAttribute('aria-expanded', String(Boolean(expanded)));
}

function applySidebarState() {
  if (!shellEl) return;
  if (mobileSidebar.matches) {
    shellEl.classList.remove('sidebar-collapsed');
  } else {
    shellEl.classList.remove('sidebar-open');
    if (sidebarOverlay) sidebarOverlay.hidden = true;
    let collapsed = false;
    try { collapsed = localStorage.getItem('lucy-sidebar-collapsed') === '1'; } catch { collapsed = false; }
    shellEl.classList.toggle('sidebar-collapsed', collapsed);
  }
  syncSidebarA11y();
}

if (sidebarToggle) {
  sidebarToggle.addEventListener('click', () => {
    if (mobileSidebar.matches) {
      const open = shellEl.classList.toggle('sidebar-open');
      if (sidebarOverlay) sidebarOverlay.hidden = !open;
    } else {
      const collapsed = shellEl.classList.toggle('sidebar-collapsed');
      try { localStorage.setItem('lucy-sidebar-collapsed', collapsed ? '1' : '0'); } catch { /* ignore */ }
    }
    syncSidebarA11y();
  });
}
if (sidebarOverlay) {
  sidebarOverlay.addEventListener('click', () => {
    shellEl?.classList.remove('sidebar-open');
    sidebarOverlay.hidden = true;
    syncSidebarA11y();
  });
}
document.querySelectorAll('.sidebar .nav').forEach(link => {
  link.addEventListener('click', () => {
    if (!mobileSidebar.matches) return;
    shellEl?.classList.remove('sidebar-open');
    if (sidebarOverlay) sidebarOverlay.hidden = true;
    syncSidebarA11y();
  });
});
mobileSidebar.addEventListener?.('change', applySidebarState);
applySidebarState();

// Panel Kirim Pesan kustom (content/embed/Components V2).
{
  const status = $('msg-status');
  const setStatus = text => { if (status) status.textContent = text; };
  const payloadFor = () => {
    const type = $('msg-type')?.value || 'json';
    const text = $('msg-json')?.value || '';
    if (type === 'content') return JSON.stringify({ content: text });
    if (type === 'embed') return JSON.stringify({ embeds: [JSON.parse(text || '{}')] });
    if (type === 'components') { const parsed = JSON.parse(text || '[]'); return JSON.stringify({ components: Array.isArray(parsed) ? parsed : [parsed] }); }
    return text;
  };
  const hint = $('msg-hint');
  $('msg-type')?.addEventListener('change', () => {
    if (!hint) return;
    const type = $('msg-type').value;
    hint.textContent = type === 'content' ? 'Teks pesan biasa.'
      : type === 'embed' ? 'JSON satu embed: {"title":"...","description":"..."}'
      : type === 'components' ? 'JSON array components (Components V2, select, button).'
      : 'JSON mentah: {"content":"...","embeds":[...],"components":[...]}';
  });
  $('msg-send')?.addEventListener('click', async () => {
    try {
      const res = await api('/api/custom-message/send', { method: 'POST', body: JSON.stringify({ channelId: $('msg-channel')?.value, json: payloadFor() }) });
      setStatus(res.ok ? '✅ Terkirim.' : '❌ ' + (res.error || 'Gagal mengirim.'));
    } catch (error) { setStatus('❌ ' + error.message); }
  });
  $('msg-save')?.addEventListener('click', async () => {
    try {
      const res = await api('/api/custom-message/save', { method: 'POST', body: JSON.stringify({ name: $('msg-name')?.value, json: payloadFor() }) });
      setStatus(res.ok ? '✅ Template tersimpan.' : '❌ ' + (res.error || 'Gagal menyimpan.'));
    } catch (error) { setStatus('❌ ' + error.message); }
  });
  const tpl = $('msg-tpl');
  const loadTemplates = async () => {
    const res = await api('/api/custom-message');
    const names = res.templates || [];
    if (tpl) {
      tpl.innerHTML = '<option value="">— pilih template —</option>' + names.map(name => '<option value="' + name.replace(/"/g, '&quot;') + '">' + name + '</option>').join('');
    }
    return res;
  };
  $('msg-list')?.addEventListener('click', async () => {
    try {
      const res = await loadTemplates();
      setStatus('📦 ' + (((res.templates || []).join(', ')) || 'Belum ada template.'));
    } catch (error) { setStatus('❌ ' + error.message); }
  });
  $('msg-load')?.addEventListener('click', async () => {
    try {
      const res = await loadTemplates();
      const name = tpl?.value;
      const payload = res.payloads?.[name];
      if (!name || !payload) return setStatus('❌ Pilih template dulu.');
      $('msg-name').value = name;
      $('msg-type').value = 'json';
      $('msg-json').value = JSON.stringify(payload, null, 2);
      setStatus('✅ Template dimuat. Klik Kirim atau edit dulu.');
    } catch (error) { setStatus('❌ ' + error.message); }
  });
  $('msg-sendtpl')?.addEventListener('click', async () => {
    try {
      const res = await loadTemplates();
      const name = tpl?.value;
      const payload = res.payloads?.[name];
      if (!name || !payload) return setStatus('❌ Pilih template dulu.');
      const sent = await api('/api/custom-message/send', { method: 'POST', body: JSON.stringify({ channelId: $('msg-channel')?.value, json: JSON.stringify(payload) }) });
      setStatus(sent.ok ? '✅ Template terkirim.' : '❌ ' + (sent.error || 'Gagal mengirim.'));
    } catch (error) { setStatus('❌ ' + error.message); }
  });
  $('msg-del')?.addEventListener('click', async () => {
    try {
      const res = await api('/api/custom-message?name=' + encodeURIComponent($('msg-name')?.value || ''), { method: 'DELETE' });
      setStatus(res.ok ? '🗑️ Template terhapus.' : '❌ ' + (res.error || 'Gagal menghapus.'));
    } catch (error) { setStatus('❌ ' + error.message); }
  });
}
