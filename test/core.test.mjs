// The vision core: find a tapped patch, keep an arrow on it, recognize the object later.
// Everything runs on synthetic scenes with exact truth (test/fixtures/scene.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadCv } from './fixtures/cv.mjs';
import { makeRemote, makeFrame, motionPath, poseH, truth, SWEEP } from './fixtures/scene.mjs';
import { preprocess, glareMask, locatePatch, StepTracker, Recognizer, edgeOutline } from '../src/vision/core.js';

const cv = await loadCv();
const remote = makeRemote(cv, 1);
const other = makeRemote(cv, 2);
const b0 = remote.buttons[0];
const D = 2 * b0.r * 0.62; // button 0's diameter in a 480x270 frame at the base pose (~13.6 px)
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const ms = (f) => (f * 1000) / 30;
const cut = (frame, c, size = 40) => frame.roi(new cv.Rect(Math.round(c.x) - size / 2, Math.round(c.y) - size / 2, size, size)).clone();

test('preprocess and glareMask return frame-sized 8-bit images', () => {
  const f = makeFrame(cv, remote, poseH({}), { glare: true });
  const p = preprocess(cv, f), g = glareMask(cv, f);
  assert.equal(p.rows, 270); assert.equal(p.cols, 480); assert.equal(p.type(), cv.CV_8UC1);
  assert.equal(g.rows, 270); assert.equal(g.cols, 480);
  assert.ok(cv.countNonZero(g) < 480 * 270, 'glare spot is masked out');
  [f, p, g].forEach((m) => m.delete());
});

test('locates after motion', () => {
  const path = motionPath('shake', 13);
  const f0 = makeFrame(cv, remote, path[0], {}), f12 = makeFrame(cv, remote, path[12], {});
  const t0 = truth(path[0], b0), t12 = truth(path[12], b0);
  const patch = cut(f0, t0);
  const hit = locatePatch(cv, f12, patch, t0, 40);
  assert.ok(hit, 'found');
  assert.ok(dist(hit, t12) <= 3, `off by ${dist(hit, t12).toFixed(1)} px`);
  [f0, f12, patch].forEach((m) => m.delete());
});

test('refuses textureless patch', () => {
  const f = makeFrame(cv, remote, poseH({}), {});
  const spot = { x: 40, y: 40 }; // soft table background, nothing to lock onto
  const patch = cut(f, spot);
  assert.equal(locatePatch(cv, f, patch, spot, 40), null);
  [f, patch].forEach((m) => m.delete());
});

function runTrack(kind, n = 120, opts = {}) {
  const path = motionPath(kind, n);
  const tr = new StepTracker(cv);
  const f0 = makeFrame(cv, remote, path[0], opts);
  assert.ok(tr.start(f0, truth(path[0], b0), 0), 'start succeeds');
  f0.delete();
  const rows = [];
  for (let f = 1; f < n; f++) {
    const fr = makeFrame(cv, remote, path[f], opts);
    const r = tr.update(fr, ms(f));
    fr.delete();
    rows.push({ f, ...r, err: r.state === 'locked' ? dist(r, truth(path[f], b0)) : null });
  }
  tr.dispose();
  return rows;
}

for (const kind of ['shake', 'tilt', 'approach']) {
  test(`tracks ${kind}`, () => {
    const rows = runTrack(kind);
    const good = rows.filter((r) => r.state === 'locked' && r.err <= D).length;
    const wild = rows.filter((r) => r.state === 'locked' && r.err > 2 * D).length;
    console.log(`  ${kind}: ${good}/${rows.length} locked within ${D.toFixed(1)} px, ${wild} wild`);
    assert.ok(good / rows.length >= 0.9, `${good}/${rows.length} good`);
    assert.ok(wild / rows.length <= 0.01, `${wild} wild`);
  });
}

// The remote moves against a cluttered background that stays put (hand motion, parallax).
// The arrow must follow the remote, not the background, and never sit confidently in the wrong place.
for (const kind of ['tilt', 'approach']) {
  test(`tracks ${kind} over a busy background`, () => {
    const rows = runTrack(kind, 120, { busy: 160 });
    const good = rows.filter((r) => r.state === 'locked' && r.err <= D).length;
    const wild = rows.filter((r) => r.state === 'locked' && r.err > 2 * D).length;
    console.log(`  ${kind} busy: ${good}/${rows.length} locked within ${D.toFixed(1)} px, ${wild} wild`);
    assert.ok(good / rows.length >= 0.9, `${good}/${rows.length} good`);
    assert.ok(wild / rows.length <= 0.01, `${wild} wild`);
  });
}

test('hides when gone', () => {
  const rows = runTrack('sweep', 110);
  const at = (f) => rows[f - 1];
  for (let f = SWEEP.gone; f < SWEEP.back; f++) assert.notEqual(at(f).state, 'locked', `frame ${f} shows an arrow with nothing there`);
  assert.equal(at(SWEEP.gone + 16).state, 'lost', 'lost about 0.5 s after it left');
  const back = rows.filter((r) => r.f >= SWEEP.home && r.f < SWEEP.home + 30 && r.state === 'locked' && r.err <= D);
  assert.ok(back.length > 0, 'locks again within 1 s of coming back');
});

function laterViews(rem, extra = {}) {
  const tilt = motionPath('tilt', 90), app = motionPath('approach', 120), shake = motionPath('shake', 60);
  return [
    [tilt[15], {}], [tilt[35], {}], [tilt[60], {}], [tilt[80], {}],
    [app[0], {}], [app[119], {}],
    [poseH({}), { glare: true }], [poseH({}), { blur: 1.5 }],
    [tilt[25], { glare: true }], [shake[40], { noise: 6 }],
  ].map(([H, o]) => ({ H, frame: makeFrame(cv, rem, H, { ...o, bgSeed: 9, ...extra }) }));
}

test('recognizes later', () => {
  const ref = makeFrame(cv, remote, poseH({}), {});
  const rec = new Recognizer(cv, ref, truth(poseH({}), b0));
  let ok = 0;
  for (const { H, frame } of laterViews(remote)) {
    const m = rec.match(frame);
    if (m.ok && dist(m.point, truth(H, b0)) <= D) ok++;
    frame.delete();
  }
  rec.dispose(); ref.delete();
  console.log(`  recognized ${ok}/10`);
  assert.ok(ok >= 9, `${ok}/10`);
});

test('rejects different remote', () => {
  const ref = makeFrame(cv, remote, poseH({}), {});
  const rec = new Recognizer(cv, ref, truth(poseH({}), b0));
  let falseHits = 0;
  for (const { frame } of laterViews(other)) { if (rec.match(frame).ok) falseHits++; frame.delete(); }
  rec.dispose(); ref.delete();
  assert.equal(falseHits, 0);
});

// Replay at home: same couch behind the remote as when the guide was saved.
test('recognizes later over the same busy background', () => {
  const ref = makeFrame(cv, remote, poseH({}), { busy: 160 });
  const rec = new Recognizer(cv, ref, truth(poseH({}), b0));
  let ok = 0;
  for (const { H, frame } of laterViews(remote, { busy: 160 })) {
    const m = rec.match(frame);
    if (m.ok && dist(m.point, truth(H, b0)) <= D) ok++;
    frame.delete();
  }
  rec.dispose(); ref.delete();
  console.log(`  recognized over busy background ${ok}/10`);
  assert.ok(ok >= 9, `${ok}/10`);
});

test('rejects different remote over the same background', () => {
  const ref = makeFrame(cv, remote, poseH({}), { busy: 160 });
  const rec = new Recognizer(cv, ref, truth(poseH({}), b0));
  let falseHits = 0;
  for (const { frame } of laterViews(other, { busy: 160 })) { if (rec.match(frame).ok) falseHits++; frame.delete(); }
  rec.dispose(); ref.delete();
  assert.equal(falseHits, 0);
});

test('edgeOutline gives a frame-sized edge map', () => {
  const ref = makeFrame(cv, remote, poseH({}), {});
  const o = edgeOutline(cv, ref);
  assert.equal(o.w, 480); assert.equal(o.h, 270); assert.equal(o.data.length, 480 * 270);
  assert.ok(o.data.some((v) => v > 0));
  ref.delete();
});

test('no leaks', () => {
  // Coarse check: a fresh 4 MB block lands higher when frame-sized Mats leak.
  const probe = () => { const p = cv._malloc(4 << 20); cv._free(p); return p; };
  const path = motionPath('shake', 60);
  const tr = new StepTracker(cv);
  const f0 = makeFrame(cv, remote, path[0], {});
  tr.start(f0, truth(path[0], b0), 0); f0.delete();
  const frames = path.map((H) => makeFrame(cv, remote, H, {}));
  for (let i = 0; i < 100; i++) tr.update(frames[i % 60], ms(i));
  const before = probe();
  for (let i = 100; i < 1100; i++) tr.update(frames[i % 60], ms(i));
  const after = probe();
  frames.forEach((m) => m.delete()); tr.dispose();
  assert.ok(after - before < 8 << 20, `heap probe moved ${((after - before) / 1e6).toFixed(1)} MB`);
});
