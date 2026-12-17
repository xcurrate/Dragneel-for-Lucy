const test = require('node:test');
const assert = require('node:assert/strict');
const { parseArgs, matches } = require('../src/commands/purge');

test('parse jumlah dan target purge', () => {
  assert.deepEqual(parseArgs(['25']), { count: 25, user: null, mode: 'all' });
  assert.deepEqual(parseArgs(['25', '<@123456789012345678>']), { count: 25, user: '123456789012345678', mode: 'all' });
  assert.deepEqual(parseArgs(['--bots', '10']), { count: 10, user: null, mode: 'bots' });
  assert.deepEqual(parseArgs(['--humans']), { count: 50, user: null, mode: 'humans' });
  assert.equal(parseArgs(['500']).count, 100);
});

test('filter pesan user/bot', () => {
  const human = { author: { id: '1', bot: false } };
  const bot = { author: { id: '2', bot: true } };
  assert.equal(matches(human, { user: null, mode: 'all' }), true);
  assert.equal(matches(human, { user: null, mode: 'bots' }), false);
  assert.equal(matches(bot, { user: null, mode: 'bots' }), true);
  assert.equal(matches(human, { user: null, mode: 'humans' }), true);
  assert.equal(matches(bot, { user: '2', mode: 'all' }), true);
  assert.equal(matches(human, { user: '2', mode: 'all' }), false);
});
