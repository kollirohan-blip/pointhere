import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GuideSaver } from '../src/ui/saver.js';

function store() {
  const db = new Map(); let n = 0; const calls = [];
  return { db, calls, saveGuide: async (g) => { await new Promise((r) => setTimeout(r, 5)); const id = g.id || `g${++n}`; db.set(id, { ...g, id }); calls.push(id); return id; } };
}
const ref = (k) => ({ ref: new Blob([`photo${k}`]), refW: 480, refH: 270, anchor: { x: 0.5, y: 0.5 } });
const later = (v, ms) => new Promise((r) => setTimeout(() => r(v), ms));

test('save and end at the same moment make one guide, not two', async () => {
  const s = store();
  const saver = new GuideSaver({ saveGuide: s.saveGuide, helperName: 'Rohan' });
  saver.setRef(1, Promise.resolve(ref(1)));
  let stopped = 0;
  const stopClips = () => later(++stopped, 15); // the voice clip takes a moment to finish
  const a = saver.save({ title: 'Switch the TV to Roku', steps: [1], stopClips, clipFor: () => null });
  const b = saver.save({ fallbackTitle: 'Help from Rohan, Dec 12', steps: [1], stopClips, clipFor: () => null }); // the call ending
  await Promise.all([a, b]);
  assert.equal(s.db.size, 1);
  assert.equal([...s.db.values()][0].title, 'Switch the TV to Roku');
});

test('a step whose photo is still being made is not left out', async () => {
  const s = store();
  const saver = new GuideSaver({ saveGuide: s.saveGuide, helperName: 'Rohan' });
  saver.setRef(1, later(ref(1), 30));
  const r = await saver.save({ title: 'T', steps: [1], clipFor: () => null });
  assert.equal(r.count, 1);
});

test('saving again adds the new steps to the same guide and can rename it', async () => {
  const s = store();
  const saver = new GuideSaver({ saveGuide: s.saveGuide, helperName: 'Rohan' });
  saver.setRef(1, Promise.resolve(ref(1)));
  const first = await saver.save({ title: 'TV', steps: [1], clipFor: () => null });
  saver.setRef(2, Promise.resolve(ref(2)));
  const clip = new Blob(['voice2']);
  const second = await saver.save({ title: 'Switch the TV to Roku', steps: [1, 2], clipFor: (n) => (n === 2 ? clip : null) });
  assert.equal(second.id, first.id);
  assert.equal(s.db.size, 1);
  const g = s.db.get(first.id);
  assert.equal(g.title, 'Switch the TV to Roku');
  assert.equal(g.steps.length, 2);
  assert.equal(g.steps[1].clip, clip);
  assert.equal(g.createdAt, s.db.get(first.id).createdAt);
});

test('an auto-save with nothing named yet uses the fallback title', async () => {
  const s = store();
  const saver = new GuideSaver({ saveGuide: s.saveGuide, helperName: 'Rohan' });
  saver.setRef(1, Promise.resolve(ref(1)));
  const r = await saver.save({ fallbackTitle: 'Help from Rohan, Dec 12', steps: [1], clipFor: () => null });
  assert.equal(r.title, 'Help from Rohan, Dec 12');
});

test('nothing to save returns null and a failed save does not block the next', async () => {
  let fail = true;
  const saver = new GuideSaver({ saveGuide: async (g) => { if (fail) { fail = false; throw new Error('quota'); } return 'g1'; }, helperName: 'R' });
  assert.equal(await saver.save({ title: 'T', steps: [], clipFor: () => null }), null);
  saver.setRef(1, Promise.resolve(ref(1)));
  await assert.rejects(saver.save({ title: 'T', steps: [1], clipFor: () => null }), /quota/);
  assert.equal((await saver.save({ title: 'T', steps: [1], clipFor: () => null })).id, 'g1');
});
