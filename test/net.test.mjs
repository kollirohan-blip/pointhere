import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeJoinLink, parseJoinLink, newSessionId } from '../src/net/link.js';
import * as P from '../src/net/protocol.js';

test('join link round-trips the name and turn servers', () => {
  const turn = [{ urls: 'turn:relay.example:443?transport=tcp', username: 'u1', credential: 'p/w+=' }];
  const url = makeJoinLink('https://x.github.io/pointhere/', { id: 'ph-abc123def0', name: 'Rohan K', turn });
  assert.ok(url.startsWith('https://x.github.io/pointhere/join.html#'), url);
  const back = parseJoinLink(new URL(url).hash);
  assert.deepEqual(back, { id: 'ph-abc123def0', name: 'Rohan K', turn });
});

test('join link without turn has no turn field', () => {
  const back = parseJoinLink(new URL(makeJoinLink('http://127.0.0.1:4420/', { id: 'ph-0000000000', name: 'Sam' })).hash);
  assert.deepEqual(back, { id: 'ph-0000000000', name: 'Sam' });
});

test('garbage links parse to null', () => {
  for (const h of ['#garbage', '', '#id=nope&n=x', '#id=ph-abc123def0&n=x&t=!!!', '#n=Sam']) assert.equal(parseJoinLink(h), null, h);
});

test('session ids look like ph- plus 10 characters', () => {
  const seen = new Set();
  for (let i = 0; i < 200; i++) { const id = newSessionId(); assert.match(id, /^ph-[a-z0-9]{10}$/); seen.add(id); }
  assert.equal(seen.size, 200);
});

const patch = { w: 40, h: 40, data: Uint8Array.from({ length: 1600 }, (_, i) => (i * 37) & 255) };

test('every protocol constructor makes a valid message', () => {
  const msgs = [P.pin(1, 0.25, 0.5, patch), P.undo(1), P.activate(2), P.save('Help from Rohan, Dec 12'), P.end(),
    P.hello('iPhone'), P.track(1, 'locked', 0.3, 0.4), P.track(1, 'lost'), P.pinned(1, true), P.pinned(2, false), P.saved('Help from Rohan, Dec 12', 3)];
  for (const m of msgs) assert.ok(P.isValid(m), JSON.stringify(m).slice(0, 80));
  assert.deepEqual(P.patchBytes(P.pin(1, 0.25, 0.5, patch).patch), patch.data);
  assert.ok(P.isValid(JSON.parse(JSON.stringify(P.pin(1, 0.25, 0.5, patch)))), 'survives JSON');
});

test('bad messages are rejected', () => {
  const good = P.pin(1, 0.25, 0.5, patch);
  assert.equal(P.isValid({ ...good, x: 1.5 }), false);
  assert.equal(P.isValid({ ...good, patch: undefined }), false);
  assert.equal(P.isValid({ ...good, patch: { ...good.patch, w: 41 } }), false, 'byte count must match w*h');
  assert.equal(P.isValid({ ...good, step: 0 }), false);
  assert.equal(P.isValid({ type: 'track', step: 1, state: 'locked' }), false, 'locked needs x, y');
  assert.equal(P.isValid({ type: 'nope' }), false);
  assert.equal(P.isValid(null), false);
  assert.equal(P.isValid({ type: 'save', title: 'x'.repeat(200) }), false);
});

test('pin carries the tap offset inside the patch', () => {
  const m = P.pin(1, 0.01, 0.5, { ...patch, ox: 4, oy: 20 });
  assert.equal(m.patch.ox, 4); assert.equal(m.patch.oy, 20);
  assert.ok(P.isValid(m));
  assert.equal(P.isValid({ ...m, patch: { ...m.patch, ox: 41 } }), false, 'offset must be inside the patch');
  assert.equal(P.pin(1, 0.5, 0.5, patch).patch.ox, 20, 'defaults to the center');
});
