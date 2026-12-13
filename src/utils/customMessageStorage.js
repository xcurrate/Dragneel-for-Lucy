const fs = require('node:fs');
const path = require('node:path');
const file = path.resolve(process.cwd(), 'data', 'custom-messages.json');

function readAll() {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (error) {
    if (error.code !== 'ENOENT') console.error('[CustomMessage] Read failed:', error.message);
    return { templates: {} };
  }
}
function writeAll(data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, file);
}
function set(name, payload) {
  const key = String(name || '').trim();
  if (!key) return null;
  const data = readAll();
  data.templates ||= {};
  data.templates[key] = payload;
  writeAll(data);
  return payload;
}
function get(name) {
  return readAll().templates?.[String(name || '').trim()] || null;
}
function list() {
  return Object.keys(readAll().templates || {}).sort();
}
function remove(name) {
  const key = String(name || '').trim();
  const data = readAll();
  if (!data.templates || !(key in data.templates)) return false;
  delete data.templates[key];
  writeAll(data);
  return true;
}
module.exports = { set, get, list, remove, readAll };
