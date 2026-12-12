import { test } from 'node:test';
import assert from 'node:assert/strict';
import { log, entries, exportJson, clear } from '../src/log.js';

test('log keeps timestamped entries in order', () => {
  clear();
  log('session-started', { id: 'ph-0000000000' });
  log('arrow-placed', { step: 1 });
  const e = entries();
  assert.equal(e.length, 2);
  assert.deepEqual(e.map((x) => x.type), ['session-started', 'arrow-placed']);
  assert.equal(e[1].step, 1);
  assert.ok(typeof e[0].t === 'number' && e[0].t <= e[1].t);
  assert.ok(typeof e[0].at === 'string');
});

test('exportJson gives a JSON blob of every entry', async () => {
  clear();
  log('call-ended', { steps: 2 });
  const b = exportJson();
  assert.equal(b.type, 'application/json');
  const parsed = JSON.parse(await b.text());
  assert.equal(parsed.entries.length, 1);
  assert.equal(parsed.entries[0].type, 'call-ended');
});
