// Timestamped event log for user testing (spec 5.8). Kept in memory and mirrored to sessionStorage.
const KEY = 'ph-log';
let list = [];
try { list = JSON.parse(globalThis.sessionStorage?.getItem(KEY) || '[]'); } catch { list = []; }
const t0 = globalThis.performance ? performance.timeOrigin : Date.now();

export function log(type, data = {}) {
  const now = Date.now();
  const e = { t: now - t0, at: new Date(now).toISOString(), type, ...data };
  list.push(e);
  try { globalThis.sessionStorage?.setItem(KEY, JSON.stringify(list.slice(-2000))); } catch { /* storage full */ }
  return e;
}
export const entries = () => list.slice();
export function clear() { list = []; try { globalThis.sessionStorage?.removeItem(KEY); } catch { /* none */ } }
export function exportJson() {
  const ua = globalThis.navigator?.userAgent || 'node';
  return new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), userAgent: ua, entries: list }, null, 1)], { type: 'application/json' });
}
/** Downloads the log (browser only). */
export function downloadLog(name = 'pointhere-log') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(exportJson());
  a.download = `${name}-${new Date().toISOString().slice(0, 19).replace(/:/g, '')}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
