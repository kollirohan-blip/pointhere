// The OpenCV build must have every function the vision core relies on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadCv } from './fixtures/cv.mjs';

const cv = await loadCv();

test('opencv has the functions the tracker needs', () => {
  for (const name of ['ORB', 'BFMatcher', 'calcOpticalFlowPyrLK', 'findHomography', 'CLAHE',
    'matchTemplate', 'Canny', 'warpPerspective', 'GFTTDetector', 'GaussianBlur', 'cvtColor']) {
    assert.equal(typeof cv[name], 'function', `cv.${name} missing`);
  }
});

test('putText availability is recorded for the fixtures', () => {
  console.log('cv.putText is', typeof cv.putText);
  assert.ok(true);
});
