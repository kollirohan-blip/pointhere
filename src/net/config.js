// Where to find the matchmaking server, and the optional relay (TURN) servers.

/** ?peer=local points both pages at the local test server (node tools/e2e.mjs starts it). */
export function peerOpts(loc = globalThis.location) {
  const q = new URLSearchParams(loc.search);
  if (q.get('peer') === 'local') return { host: '127.0.0.1', port: 9000, path: '/ph', secure: false };
  return undefined; // PeerJS cloud
}

/** Turns what the helper pasted into an iceServers array: a JSON list, or a URL that returns one. */
export async function resolveRelay(text, fetchFn = globalThis.fetch) {
  const s = String(text || '').trim();
  if (!s) return [];
  let list;
  if (s.startsWith('[') || s.startsWith('{')) list = JSON.parse(s);
  else if (/^https:\/\//.test(s)) list = await (await fetchFn(s)).json();
  else throw new Error('relay must be a JSON list or an https link');
  if (list && !Array.isArray(list)) list = list.iceServers;
  if (!Array.isArray(list) || !list.every((x) => x && x.urls)) throw new Error('no servers found');
  return list;
}
