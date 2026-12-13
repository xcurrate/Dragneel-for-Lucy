const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const customMessage = require('../src/services/customMessage');

test('parse JSON content/embed/components', () => {
  const { payload } = customMessage.parsePayload(JSON.stringify({ content: 'halo', embeds: [{ title: 'T' }], components: [{ type: 1 }] }));
  assert.equal(payload.content, 'halo');
  assert.equal(payload.embeds.length, 1);
  assert.equal(payload.components.length, 1);
});

test('tolak JSON invalid / kosong', () => {
  assert.ok(customMessage.parsePayload('{bad').error);
  assert.ok(customMessage.parsePayload('{}').error);
  assert.ok(customMessage.parsePayload('[1,2]').error);
});

test('simpan, ambil, list, hapus template', () => {
  const old = process.cwd();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'msg-'));
  process.chdir(tmp);
  try {
    const store = require('../src/utils/customMessageStorage');
    store.set('halo', { content: 'hai' });
    assert.deepEqual(store.get('halo'), { content: 'hai' });
    assert.deepEqual(store.list(), ['halo']);
    assert.equal(store.remove('halo'), true);
    assert.equal(store.get('halo'), null);
  } finally {
    process.chdir(old);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('komponen V2 otomatis memakai flag 32768', () => {
  const v2 = customMessage.buildPayload({ components: [{ type: 17, components: [{ type: 10, content: 'hi' }] }] });
  assert.equal(v2.flags, 32768);
  assert.equal(customMessage.buildPayload({ content: 'hi' }).flags, undefined);
  assert.equal(customMessage.buildPayload({ components: [{ type: 1, components: [{ type: 2, style: 1, label: 'x', custom_id: 'y' }] }] }).flags, undefined);
});
