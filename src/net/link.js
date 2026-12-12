// Invite links: join.html#id=<session>&n=<helper name>[&t=<base64url JSON of TURN servers>]
const ID = /^ph-[a-z0-9]{10}$/;

const b64url = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64url = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));

export function makeJoinLink(baseUrl, { id, name, turn }) {
  const base = baseUrl.replace(/[^/]*$/, ''); // folder of the page
  const q = new URLSearchParams({ id, n: name });
  if (turn && turn.length) q.set('t', b64url(JSON.stringify(turn)));
  return `${base}join.html#${q}`;
}

export function parseJoinLink(hash) {
  const q = new URLSearchParams(String(hash || '').replace(/^#/, ''));
  const id = q.get('id'), name = q.get('n');
  if (!id || !ID.test(id) || !name) return null;
  const out = { id, name: name.slice(0, 40) };
  if (q.has('t')) {
    try {
      const turn = JSON.parse(unb64url(q.get('t')));
      if (!Array.isArray(turn) || !turn.every((s) => s && (typeof s.urls === 'string' || Array.isArray(s.urls)))) return null;
      out.turn = turn;
    } catch { return null; }
  }
  return out;
}

export function newSessionId() {
  const abc = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const r = crypto.getRandomValues(new Uint8Array(10));
  return 'ph-' + Array.from(r, (b) => abc[b % 36]).join('');
}
