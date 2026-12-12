// Messages sent over the PeerJS data channel (JSON). Coordinates are normalized 0..1.
// helper -> relative: pin, undo, activate, save, end
// relative -> helper: hello, track, pinned, saved

const toB64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
export const patchBytes = (p) => Uint8Array.from(atob(p.b64), (c) => c.charCodeAt(0));

export const pin = (step, x, y, patch) => ({
  type: 'pin', step, x, y,
  patch: { w: patch.w, h: patch.h, ox: patch.ox ?? patch.w / 2, oy: patch.oy ?? patch.h / 2, b64: toB64(patch.data) },
});
export const undo = (step) => ({ type: 'undo', step });
export const activate = (step) => ({ type: 'activate', step });
export const save = (title) => ({ type: 'save', title });
export const end = () => ({ type: 'end' });
export const hello = (device) => ({ type: 'hello', device });
export const track = (step, state, x, y) => (state === 'locked' ? { type: 'track', step, state, x, y } : { type: 'track', step, state });
export const pinned = (step, ok) => ({ type: 'pinned', step, ok });
export const saved = (title, steps) => ({ type: 'saved', title, steps });

const isStep = (s) => Number.isInteger(s) && s >= 1 && s <= 99;
const isUnit = (v) => typeof v === 'number' && v >= 0 && v <= 1;
const isText = (t, max) => typeof t === 'string' && t.length <= max;

function isPatch(p) {
  if (!p || !Number.isInteger(p.w) || !Number.isInteger(p.h) || p.w < 8 || p.h < 8 || p.w > 128 || p.h > 128 || typeof p.b64 !== 'string') return false;
  if (!(p.ox >= 0 && p.ox <= p.w && p.oy >= 0 && p.oy <= p.h)) return false;
  try { return patchBytes(p).length === p.w * p.h; } catch { return false; }
}

export function isValid(m) {
  if (!m || typeof m !== 'object') return false;
  switch (m.type) {
    case 'pin': return isStep(m.step) && isUnit(m.x) && isUnit(m.y) && isPatch(m.patch);
    case 'undo': case 'activate': return isStep(m.step);
    case 'save': return isText(m.title, 80);
    case 'end': return true;
    case 'hello': return isText(m.device, 60);
    case 'track': return isStep(m.step) && ['locked', 'searching', 'lost'].includes(m.state) && (m.state !== 'locked' || (isUnit(m.x) && isUnit(m.y)));
    case 'pinned': return isStep(m.step) && typeof m.ok === 'boolean';
    case 'saved': return isText(m.title, 80) && Number.isInteger(m.steps) && m.steps >= 0;
    default: return false;
  }
}
