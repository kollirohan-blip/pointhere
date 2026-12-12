import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Steps } from '../src/ui/steps.js';

test('a new step is placing until the phone confirms it, then it is showing', () => {
  const s = new Steps();
  assert.equal(s.add(), 1);
  assert.equal(s.label(1), 'placing…');
  s.pinned(1, true);
  assert.equal(s.active, 1);
  assert.equal(s.label(1), 'showing now');
});

test('placing a new step makes the previous one done', () => {
  const s = new Steps();
  s.pinned(s.add(), true);
  s.pinned(s.add(), true);
  assert.equal(s.active, 2);
  assert.equal(s.label(1), 'done');
  assert.equal(s.count, 2);
});

test('a step that failed to lock on is removed and its number is reused', () => {
  const s = new Steps();
  s.pinned(s.add(), true);
  const n = s.add();
  s.pinned(n, false);
  assert.equal(s.count, 1);
  assert.equal(s.active, 1);
  assert.equal(s.add(), 2);
});

test('an earlier step can be shown again', () => {
  const s = new Steps();
  s.pinned(s.add(), true); s.pinned(s.add(), true);
  assert.equal(s.activate(1), true);
  assert.equal(s.label(1), 'showing now'); assert.equal(s.label(2), 'done');
  assert.equal(s.activate(9), false);
});

test('undo removes the last step and shows the one before it', () => {
  const s = new Steps();
  s.pinned(s.add(), true); s.pinned(s.add(), true);
  assert.deepEqual(s.undo(), { removed: 2, activate: 1 });
  assert.equal(s.count, 1); assert.equal(s.active, 1);
  assert.deepEqual(s.undo(), { removed: 1, activate: null });
  assert.equal(s.undo(), null);
});

test('undo waits while a step is still placing', () => {
  const s = new Steps();
  assert.equal(s.canUndo, false);
  s.pinned(s.add(), true);
  assert.equal(s.canUndo, true);
  s.add();
  assert.equal(s.canUndo, false, 'step 2 is placing');
  s.pinned(2, false);
  assert.equal(s.canUndo, true);
});
