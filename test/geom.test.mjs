import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyH, fitRect, videoToScreen, screenToVideo, toNorm, fromNorm, arrowPose } from '../src/geom.js';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);

test('identity homography returns the point', () => {
  const p = applyH([1, 0, 0, 0, 1, 0, 0, 0, 1], { x: 12.5, y: -3 });
  close(p.x, 12.5); close(p.y, -3);
});

test('translation homography moves the point', () => {
  const p = applyH([1, 0, 5, 0, 1, -3, 0, 0, 1], { x: 10, y: 20 });
  close(p.x, 15); close(p.y, 17);
});

test('cover fit of 1280x720 into a 390x844 phone', () => {
  const r = fitRect(1280, 720, 390, 844, 'cover');
  close(r.scale, 844 / 720);
  close(r.x, (390 - 1280 * 844 / 720) / 2);
  close(r.y, 0);
});

test('screen and video mappings round-trip', () => {
  for (const mode of ['cover', 'contain']) {
    const v = { x: 700, y: 300 };
    const s = videoToScreen(v, 1280, 720, 390, 844, mode);
    const back = screenToVideo(s, 1280, 720, 390, 844, mode);
    close(back.x, v.x); close(back.y, v.y);
  }
});

test('maps after rotation', () => {
  const n = { x: 0.25, y: 0.75 };
  for (const [w, h] of [[1280, 720], [720, 1280]]) {
    const v = fromNorm(n, w, h);
    const s = videoToScreen(v, w, h, 390, 844, 'cover');
    const back = toNorm(screenToVideo(s, w, h, 390, 844, 'cover'), w, h);
    close(back.x, n.x); close(back.y, n.y);
  }
  // portrait video fills a portrait screen differently from landscape video
  const a = videoToScreen(fromNorm(n, 1280, 720), 1280, 720, 390, 844, 'cover');
  const b = videoToScreen(fromNorm(n, 720, 1280), 720, 1280, 390, 844, 'cover');
  assert.notDeepEqual(a, b);
});

test('letterbox bars map to null in contain mode', () => {
  // 1280x720 in a 1000x1000 box: bars above and below
  assert.equal(screenToVideo({ x: 500, y: 10 }, 1280, 720, 1000, 1000, 'contain'), null);
  assert.ok(screenToVideo({ x: 500, y: 500 }, 1280, 720, 1000, 1000, 'contain'));
});

test('arrow comes from the side with the most room', () => {
  // wide box, target near the right edge: the left has the most room
  const a = arrowPose({ x: 970, y: 300 }, 1000, 600);
  assert.ok(a.tail.x < 970 && a.tail.y === 300, `tail ${JSON.stringify(a.tail)}`);
  // tall phone, target near the top: the arrow comes from below
  const b = arrowPose({ x: 200, y: 40 }, 390, 844);
  assert.ok(b.tail.y > 40 && b.tail.x === 200, `tail ${JSON.stringify(b.tail)}`);
});

test('processing size keeps the long side at 480', async () => {
  // pump.js touches document only inside the class, so the helper is importable in Node
  const { processSize } = await import('../src/vision/pump.js');
  assert.deepEqual(processSize(1280, 720), { w: 480, h: 270 });
  assert.deepEqual(processSize(720, 1280), { w: 270, h: 480 });
  assert.deepEqual(processSize(640, 480), { w: 480, h: 360 });
});
