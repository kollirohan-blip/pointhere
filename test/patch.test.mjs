import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rgbaToGray, cutPatch } from '../src/vision/patch.js';

const W = 100, H = 60;
const gray = Uint8Array.from({ length: W * H }, (_, i) => (i % W) + Math.floor(i / W)); // value = x + y

test('rgbaToGray matches the OpenCV weights', () => {
  const g = rgbaToGray(Uint8ClampedArray.from([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 200, 100, 50, 255]));
  assert.deepEqual(Array.from(g), [76, 150, 29, 124]);
});

test('patch is centered on the tap away from the edges', () => {
  const p = cutPatch(gray, W, H, 50, 30, 40);
  assert.equal(p.w, 40); assert.equal(p.h, 40); assert.equal(p.ox, 20); assert.equal(p.oy, 20);
  assert.equal(p.data[0], 30 + 10, 'top-left pixel is (30, 10)');
});

test('patch slides inside the frame near an edge and remembers where the tap is', () => {
  const p = cutPatch(gray, W, H, 3, 58, 40);
  assert.equal(p.w, 40); assert.equal(p.h, 40);
  assert.equal(p.ox, 3); assert.equal(p.oy, 58 - 20);
  assert.equal(p.data[p.oy * 40 + p.ox], 3 + 58, 'the offset points at the tapped pixel');
});
