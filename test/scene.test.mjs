// The synthetic scenes used to measure tracking must be textured, distinct and honest about truth.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadCv } from './fixtures/cv.mjs';
import { makeRemote, makeFrame, motionPath, truth } from './fixtures/scene.mjs';

const cv = await loadCv();

test('a remote has enough texture for ORB', () => {
  const r = makeRemote(cv, 1);
  assert.equal(r.img.cols, 200); assert.equal(r.img.rows, 360);
  const orb = new cv.ORB(1000); const kp = new cv.KeyPointVector(); const none = new cv.Mat();
  orb.detect(r.img, kp, none);
  assert.ok(kp.size() >= 300, `only ${kp.size()} keypoints`);
  assert.ok(r.buttons.length >= 12);
  orb.delete(); kp.delete(); none.delete(); r.img.delete();
});

test('different seeds give different remotes', () => {
  const a = makeRemote(cv, 1), b = makeRemote(cv, 2);
  const d = new cv.Mat(); cv.absdiff(a.img, b.img, d);
  assert.ok(cv.mean(d)[0] > 10, `mean diff ${cv.mean(d)[0]}`);
  a.img.delete(); b.img.delete(); d.delete();
});

test('truth points at button 0 in the frame', () => {
  const r = makeRemote(cv, 1); const b0 = r.buttons[0];
  const H = [1, 0, 240 - b0.x, 0, 1, 135 - b0.y, 0, 0, 1];
  const f = makeFrame(cv, r, H, {});
  assert.equal(f.cols, 480); assert.equal(f.rows, 270);
  const t = truth(H, b0);
  assert.ok(Math.abs(t.x - 240) < 1e-9 && Math.abs(t.y - 135) < 1e-9);
  const tpl = r.img.roi(new cv.Rect(b0.x - 20, b0.y - 20, 40, 40));
  const win = f.roi(new cv.Rect(Math.round(t.x) - 20, Math.round(t.y) - 20, 40, 40));
  const out = new cv.Mat(); cv.matchTemplate(win, tpl, out, cv.TM_CCOEFF_NORMED);
  assert.ok(out.data32F[0] > 0.9, `correlation ${out.data32F[0]}`);
  [r.img, f, tpl, win, out].forEach((m) => m.delete());
});

test('motion paths have the requested length and stay finite', () => {
  for (const kind of ['shake', 'tilt', 'approach', 'sweep']) {
    const p = motionPath(kind, 90);
    assert.equal(p.length, 90);
    assert.ok(p.every((H) => H.length === 9 && H.every(Number.isFinite)), kind);
  }
});
