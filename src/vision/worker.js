// Tracking worker (module worker): loads OpenCV.js, then hands every message to the engine.
import { createEngine } from './engine.js';

let engine = null;

async function loadCv(url) {
  const text = await (await fetch(url)).text();
  (0, eval)(text); // global scope: the UMD wrapper sets self.cv
  let m = self.cv;
  if (m instanceof Promise) m = await m;
  if (!m.Mat) {
    await new Promise((resolve) => {
      const iv = setInterval(() => { if (m.Mat) { clearInterval(iv); resolve(); } }, 30);
      m.onRuntimeInitialized = () => { clearInterval(iv); resolve(); };
    });
  }
  return m;
}

self.onmessage = async (e) => {
  const msg = e.data;
  if (msg.type === 'init') {
    try {
      engine = createEngine(await loadCv(msg.cvUrl), (m, transfer) => postMessage(m, transfer || []));
      postMessage({ type: 'ready' });
    } catch (err) { postMessage({ type: 'error', message: String(err && err.message || err), during: 'init' }); }
    return;
  }
  if (!engine) { if (msg.type === 'frame') postMessage({ type: 'track', id: msg.id, step: null, state: 'idle', ok: false }); return; }
  engine.handle(msg);
};
