// The tracking engine behind the worker, driven message by message with synthetic frames.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadCv } from './fixtures/cv.mjs';
import { makeRemote, makeFrame, motionPath, poseH, truth } from './fixtures/scene.mjs';
import { cutPatch } from '../src/vision/patch.js';
import { createEngine } from '../src/vision/engine.js';

const cv = await loadCv();
const remote = makeRemote(cv, 1);
const b0 = remote.buttons[0];
const D = 2 * b0.r * 0.62;

function rig() {
  const out = [];
  const eng = createEngine(cv, (m) => out.push(m));
  let id = 0;
  const feed = (H, t, size) => {
    const f = makeFrame(cv, remote, H, size ? { size } : {});
    const msg = { type: 'frame', id: ++id, w: f.cols, h: f.rows, rgba: new Uint8Array(f.data).buffer, t };
    f.delete();
    const before = out.length;
    eng.handle(msg);
    return out.slice(before);
  };
  const pinAt = (H, p, step = 1) => {
    const f = makeFrame(cv, remote, H, {});
    const patch = cutPatch(new Uint8Array(f.data), f.cols, f.rows, p.x, p.y, 40);
    eng.handle({ type: 'pin', step, x: p.x / f.cols, y: p.y / f.rows, patch });
    f.delete();
  };
  return { eng, out, feed, pinAt };
}

test('a pin locks on and every frame gets one answer', () => {
  const { out, feed, pinAt } = rig();
  const path = motionPath('shake', 40);
  pinAt(path[0], truth(path[0], b0));
  let answers = 0, near = 0;
  for (let i = 1; i < 40; i++) {
    const r = feed(path[i], i * 33);
    const tr = r.filter((m) => m.type === 'track');
    assert.equal(tr.length, 1, `frame ${i} got ${tr.length} answers`);
    answers++;
    const t = truth(path[i], b0);
    if (tr[0].state === 'locked' && Math.hypot(tr[0].x * 480 - t.x, tr[0].y * 270 - t.y) <= D) near++;
  }
  const pinned = out.find((m) => m.type === 'pinned');
  assert.ok(pinned && pinned.ok && pinned.frameId === 1, JSON.stringify(pinned));
  assert.ok(near >= 35, `${near}/39 near`);
});

test('a tap on blank plastic fails after about 1 s instead of guessing', () => {
  const { out, feed, eng } = rig();
  const H = poseH({});
  const f = makeFrame(cv, remote, H, {});
  const p = { x: 30, y: 30 }; // soft background
  eng.handle({ type: 'pin', step: 1, x: p.x / 480, y: p.y / 270, patch: cutPatch(new Uint8Array(f.data), 480, 270, p.x, p.y, 40) });
  f.delete();
  for (let i = 1; i <= 40; i++) feed(H, i * 33);
  const pinned = out.filter((m) => m.type === 'pinned');
  assert.equal(pinned.length, 1);
  assert.equal(pinned[0].ok, false);
});

test('maps after rotation: turning the phone mid-call keeps the arrow', () => {
  const { out, feed, pinAt } = rig();
  const H0 = poseH({});
  pinAt(H0, truth(H0, b0));
  for (let i = 1; i <= 10; i++) feed(H0, i * 33);
  // The phone turns to portrait: frames are now 270x480 and the remote appears rotated 90 degrees.
  const Hp = poseH({ cx: 135, cy: 240, rot: -90 });
  let near = 0;
  for (let i = 11; i <= 70; i++) {
    const r = feed(Hp, i * 33, { w: 270, h: 480 });
    const tr = r.find((m) => m.type === 'track');
    const t = truth(Hp, b0);
    if (i > 40 && tr.state === 'locked' && Math.hypot(tr.x * 270 - t.x, tr.y * 480 - t.y) <= D) near++;
  }
  assert.deepEqual(out.filter((m) => m.type === 'error').map((m) => m.message), [], 'no errors');
  assert.ok(near >= 25, `${near}/30 frames near the button after turning`);
});

test('after turning away from the device, the phone says it is lost', () => {
  const { feed, pinAt } = rig();
  const H0 = poseH({});
  pinAt(H0, truth(H0, b0));
  for (let i = 1; i <= 10; i++) feed(H0, i * 33);
  // Portrait frames with the remote far off to the side (out of view).
  const away = poseH({ cx: 900, cy: 240, rot: -90 });
  const states = [];
  for (let i = 11; i <= 50; i++) states.push(feed(away, i * 33, { w: 270, h: 480 }).find((m) => m.type === 'track').state);
  assert.ok(!states.includes('locked'), 'no arrow with nothing there');
  assert.equal(states.at(-1), 'lost', `ends lost, got ${[...new Set(states)].join(',')}`);
});
