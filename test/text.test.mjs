import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autoTitle, deviceName } from '../src/ui/text.js';

test('auto-saved guides are titled with the helper and the date', () => {
  assert.equal(autoTitle('Rohan', new Date(2026, 11, 12)), 'Help from Rohan, Dec 12');
});

test('device names are plain words', () => {
  assert.equal(deviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15'), 'iPhone');
  assert.equal(deviceName('Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/150 Mobile'), 'Android phone');
  assert.equal(deviceName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/158'), 'computer');
});
