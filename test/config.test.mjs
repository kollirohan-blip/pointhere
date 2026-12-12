import { test } from 'node:test';
import assert from 'node:assert/strict';
import { peerOpts, resolveRelay } from '../src/net/config.js';

test('peer=local points at the local server', () => {
  assert.deepEqual(peerOpts({ search: '?peer=local' }), { host: '127.0.0.1', port: 9000, path: '/ph', secure: false });
  assert.equal(peerOpts({ search: '' }), undefined);
});

test('relay accepts a pasted list or a credentials link', async () => {
  const list = [{ urls: 'turn:a:443', username: 'u', credential: 'c' }];
  assert.deepEqual(await resolveRelay(''), []);
  assert.deepEqual(await resolveRelay(JSON.stringify(list)), list);
  assert.deepEqual(await resolveRelay(JSON.stringify({ iceServers: list })), list);
  const fake = async (u) => ({ json: async () => (u === 'https://x.metered.live/api?apiKey=k' ? list : null) });
  assert.deepEqual(await resolveRelay('https://x.metered.live/api?apiKey=k', fake), list);
  await assert.rejects(resolveRelay('http://insecure'), /https/);
  await assert.rejects(resolveRelay('[{"nope":1}]'), /no servers/);
});
