// Tracking worker (module worker). Loads OpenCV.js, keeps the active step's arrow on its object.
// Coordinates in and out are normalized 0..1 of the frame; internally processing pixels.
import { preprocess, locatePatch, StepTracker, Recognizer, edgeOutline } from './core.js';

let cv = null;
let latest = null;       // newest preprocessed frame {id, gray, pre, w, h, t}
const steps = new Map(); // step -> {ref: Mat (preprocessed), anchor: {x, y} px}
let target = null;       // {step, tracker: StepTracker|null, recog: Recognizer|null, lostSince}
let pending = null;      // {step, x, y, patch: Mat, ox, oy, deadline}
let mode = 'live';       // 'live' | 'replay'

const LOCATE_RADIUS = 40;
const PIN_TIMEOUT_MS = 1000;
const REACQUIRE_AFTER_MS = 1500; // replay: fall back to recognition after this long lost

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

function grayFrom(w, h, bytes) {
  if (bytes.length === w * h) {
    const g = new cv.Mat(h, w, cv.CV_8UC1);
    g.data.set(bytes);
    return g;
  }
  const rgba = new cv.Mat(h, w, cv.CV_8UC4);
  rgba.data.set(bytes);
  const g = new cv.Mat();
  cv.cvtColor(rgba, g, cv.COLOR_RGBA2GRAY);
  rgba.delete();
  return g;
}

function dropTarget() {
  if (!target) return;
  target.tracker?.dispose();
  target.recog?.dispose();
  target = null;
}

function dropPending() {
  if (pending) { pending.patch.delete(); pending = null; }
}

function setLatest(f) {
  if (latest) { latest.gray.delete(); latest.pre.delete(); }
  latest = f;
}

/** Tries to place a pending pin on the newest frame. */
function tryPin(f) {
  const p = pending;
  if (p.deadline === null) p.deadline = f.t + PIN_TIMEOUT_MS;
  const hint = { x: p.x * f.w, y: p.y * f.h };
  const hit = locatePatch(cv, f.gray, p.patch, hint, LOCATE_RADIUS);
  if (hit) {
    const anchor = { x: hit.x + (p.ox - p.patch.cols / 2), y: hit.y + (p.oy - p.patch.rows / 2) };
    const tracker = new StepTracker(cv);
    if (tracker.start(f.pre, anchor, f.t)) {
      dropTarget();
      steps.get(p.step)?.ref.delete();
      steps.set(p.step, { ref: f.pre.clone(), anchor });
      target = { step: p.step, tracker, recog: null, lostSince: null };
      postMessage({ type: 'pinned', step: p.step, ok: true, frameId: f.id, x: anchor.x / f.w, y: anchor.y / f.h, score: hit.score });
      dropPending();
      return;
    }
    tracker.dispose();
  }
  if (f.t >= p.deadline) {
    postMessage({ type: 'pinned', step: p.step, ok: false });
    dropPending();
  }
}

/** Runs recognition or tracking for the active target on frame f. Returns {state, x?, y?} in px. */
function follow(f) {
  const t = target;
  if (t.tracker) {
    const r = t.tracker.update(f.pre, f.t);
    if (r.state === 'locked') { t.lostSince = null; return r; }
    t.lostSince ??= f.t;
    if (t.recog && f.t - t.lostSince > REACQUIRE_AFTER_MS) { t.tracker.dispose(); t.tracker = null; }
    return r;
  }
  if (t.recog) {
    const m = t.recog.match(f.pre);
    if (m.ok) {
      const tracker = new StepTracker(cv);
      if (tracker.start(f.pre, m.point, f.t)) { t.tracker = tracker; t.lostSince = null; }
      else tracker.dispose();
      return { state: 'locked', x: m.point.x, y: m.point.y };
    }
  }
  return { state: 'searching' };
}

function onFrame(msg) {
  const gray = grayFrom(msg.w, msg.h, new Uint8Array(msg.rgba));
  const pre = preprocess(cv, gray);
  const f = { id: msg.id, gray, pre, w: msg.w, h: msg.h, t: msg.t };
  setLatest(f);
  if (pending) tryPin(f);
  const kind = mode === 'replay' ? 'recog' : 'track';
  if (!target) { postMessage({ type: kind, id: f.id, step: null, state: 'idle', ok: false }); return; }
  const r = follow(f);
  const locked = r.state === 'locked';
  postMessage({
    type: kind, id: f.id, step: target.step, state: r.state, ok: locked,
    ...(locked ? { x: r.x / f.w, y: r.y / f.h } : {}),
  });
}

function onPin(msg) {
  dropPending();
  const { w, h } = msg.patch;
  const patch = new cv.Mat(h, w, cv.CV_8UC1);
  patch.data.set(msg.patch.data);
  pending = { step: msg.step, x: msg.x, y: msg.y, patch, ox: msg.patch.ox ?? w / 2, oy: msg.patch.oy ?? h / 2, deadline: null };
}

function onActivate(msg) {
  const s = steps.get(msg.step);
  if (!s) return;
  dropTarget();
  target = { step: msg.step, tracker: null, recog: new Recognizer(cv, s.ref, s.anchor), lostSince: null };
}

function onUndo(msg) {
  if (pending && pending.step === msg.step) dropPending();
  if (target && target.step === msg.step) dropTarget();
  steps.get(msg.step)?.ref.delete();
  steps.delete(msg.step);
}

function onReplay(msg) {
  dropTarget(); dropPending();
  mode = 'replay';
  const { w, h, data } = msg.ref;
  const gray = grayFrom(w, h, new Uint8Array(data.buffer ?? data));
  const pre = preprocess(cv, gray);
  gray.delete();
  const anchor = { x: msg.anchor.x * w, y: msg.anchor.y * h };
  target = { step: msg.step ?? 1, tracker: null, recog: new Recognizer(cv, pre, anchor), lostSince: null };
  pre.delete();
}

function onOutline(msg) {
  const { w, h, data } = msg.ref;
  const gray = grayFrom(w, h, new Uint8Array(data.buffer ?? data));
  const o = edgeOutline(cv, gray);
  gray.delete();
  postMessage({ type: 'outline', w: o.w, h: o.h, data: o.data }, [o.data.buffer]);
}

function onReset() {
  dropTarget(); dropPending();
  for (const s of steps.values()) s.ref.delete();
  steps.clear();
  mode = 'live';
}

self.onmessage = async (e) => {
  const msg = e.data;
  try {
    if (msg.type === 'init') {
      cv = await loadCv(msg.cvUrl);
      postMessage({ type: 'ready' });
      return;
    }
    if (!cv) { if (msg.type === 'frame') postMessage({ type: 'track', id: msg.id, step: null, state: 'idle', ok: false }); return; }
    if (msg.type === 'frame') onFrame(msg);
    else if (msg.type === 'pin') onPin(msg);
    else if (msg.type === 'activate') onActivate(msg);
    else if (msg.type === 'undo') onUndo(msg);
    else if (msg.type === 'replay') onReplay(msg);
    else if (msg.type === 'outline') onOutline(msg);
    else if (msg.type === 'reset') onReset();
  } catch (err) {
    postMessage({ type: 'error', message: String(err && err.message || err), during: msg.type });
    if (msg.type === 'frame') postMessage({ type: mode === 'replay' ? 'recog' : 'track', id: msg.id, step: null, state: 'error', ok: false });
  }
};
