// The offline cache must list every file the app needs, or replays break with no internet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const walk = (dir) => readdirSync(root + dir).flatMap((f) => (statSync(root + dir + '/' + f).isDirectory() ? walk(dir + '/' + f) : [dir + '/' + f]));

test('service worker caches every page, script, style and library', () => {
  const sw = readFileSync(root + 'sw.js', 'utf8');
  const listed = new Set(JSON.parse(sw.match(/const FILES = (\[[\s\S]*?\]);/)[1].replace(/'/g, '"').replace(/,\s*\]/, ']')));
  const needed = [...walk('src'), ...walk('css'), ...walk('vendor'), 'index.html', 'help.html', 'join.html', 'guide.html',
    'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
  const missing = needed.filter((f) => !listed.has(f));
  assert.deepEqual(missing, []);
  for (const f of listed) if (f !== './') statSync(root + f); // every listed file exists
});
