// Relative page (phone): join from the link, show the camera, keep the helper's arrows on real buttons.
import '../sw-register.js';
import { parseJoinLink } from '../net/link.js';
import { joinSession } from '../net/session.js';
import { peerOpts } from '../net/config.js';
import * as P from '../net/protocol.js';
import { videoToScreen, fromNorm } from '../geom.js';
import { FramePump } from '../vision/pump.js';
import { drawArrow, fitCanvas } from './arrow.js';
import { Steps } from './steps.js';
import { ClipRecorder } from '../audio/clips.js';
import { saveGuide, listGuides } from '../store/guides.js';
import { GuideSaver } from './saver.js';
import { autoTitle, deviceName } from './text.js';
import { log, downloadLog } from '../log.js';

const $ = (id) => document.getElementById(id);
const SCREENS = ['intro', 'bad-link', 'denied', 'live', 'saved', 'ended'];
const show = (id) => { for (const s of SCREENS) $(s).hidden = s !== id; };
const OBJECT_WORD = 'the device';
const LINK_GRACE_MS = 6000;

// A new invite link opened in the same tab only changes the part after '#': start fresh.
window.addEventListener('hashchange', () => location.reload());

const link = parseJoinLink(location.hash);
const state = {
  link, session: null, stream: null, worker: null, workerReady: false, pump: null,
  steps: new Steps(), saver: new GuideSaver({ saveGuide, helperName: link ? link.name : '' }), clips: null, lastTrack: null, lastFrameId: 0,
  lastSentTrack: 0, lastSentState: '', waitingPins: [], ended: false, wakeLock: null,
  lockedOnce: new Set(), wasLost: false,
};
window.__ph = state; // read by the e2e test

listGuides().then((g) => { if (g.length) $('my-guides').hidden = false; }).catch(() => {});

if (!link) show('bad-link');
else {
  $('intro-title').textContent = `${link.name} wants to see what you see.`;
  show('intro');
  startWorker(); // start downloading the tracker while they read
}

function startWorker() {
  const w = new Worker(new URL('../vision/worker.js', import.meta.url), { type: 'module' });
  state.worker = w;
  w.addEventListener('message', (e) => onWorker(e.data));
  w.addEventListener('error', (e) => log('worker-error', { message: e.message }));
  w.postMessage({ type: 'init', cvUrl: new URL('../../vendor/opencv.js', import.meta.url).href });
}

$('start').addEventListener('click', start);
$('retry').addEventListener('click', start);

async function start() {
  $('start').disabled = true;
  try {
    state.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: { echoCancellation: true, noiseSuppression: true },
    });
  } catch (e) {
    log('camera-error', { name: e.name });
    $('denied-msg').textContent = e.name === 'NotAllowedError' || e.name === 'SecurityError'
      ? "PointHere can't use the camera. Open Settings → Safari → Camera, choose Allow, then come back and tap Try again."
      : "PointHere couldn't start the camera. Close other apps that use the camera, then tap Try again.";
    show('denied');
    $('start').disabled = false;
    return;
  }
  const v = $('video');
  v.srcObject = state.stream;
  show('live');
  $('who').textContent = `Connecting to ${link.name}…`;
  await v.play().catch(() => {});
  keepAwake();
  join();
  requestAnimationFrame(drawLoop);
}

async function keepAwake() {
  try { state.wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* not supported */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && state.session && !state.ended) keepAwake(); });

function join() {
  const s = joinSession({ id: link.id, iceServers: link.turn || [], peerOpts: peerOpts(), stream: state.stream });
  state.session = s;
  s.on('connected', () => {
    $('who').textContent = `Connected to ${link.name}`;
    s.send(P.hello(deviceName()));
    log('joined', { id: link.id });
  });
  s.on('call', (remote) => {
    state.clips = new ClipRecorder(remote);
    const a = $('voice');
    a.srcObject = remote;
    a.play().catch(() => { $('hear').hidden = false; });
  });
  s.on('message', onHelper);
  s.on('closed', () => finish('disconnected'));
  // A closed laptop or lost Wi-Fi never says goodbye: give it a few seconds to recover, then end.
  let dropTimer = 0;
  s.on('link', (st) => {
    log('link', { state: st });
    clearTimeout(dropTimer);
    if (st === 'failed' || st === 'closed') finish('connection-' + st);
    else if (st === 'disconnected') dropTimer = setTimeout(() => finish('connection-lost'), LINK_GRACE_MS);
  });
  s.on('error', (e) => {
    log('error', e);
    if (e.type === 'peer-unavailable') {
      $('ended-title').textContent = `${link.name}'s call has ended.`;
      stopEverything(); show('ended');
    }
  });
}

$('hear').addEventListener('click', () => { $('voice').play(); $('hear').hidden = true; });

// Triple-tap "Connected to …" for the test log.
$('who').addEventListener('click', (e) => { if (e.detail === 3) downloadLog('pointhere-phone-log'); });

$('end').addEventListener('click', () => { state.session?.send(P.end()); finish('ended-by-relative'); });

// ---- messages from the helper ----
function onHelper(m) {
  if (m.type === 'pin') {
    state.steps.add(); // keeps numbering in step with the helper
    state.clips?.start(m.step);
    const msg = { type: 'pin', step: m.step, x: m.x, y: m.y, patch: { w: m.patch.w, h: m.patch.h, ox: m.patch.ox, oy: m.patch.oy, data: P.patchBytes(m.patch) } };
    if (state.workerReady) state.worker.postMessage(msg);
    else state.waitingPins = [msg];
    log('arrow-placed', { step: m.step });
  } else if (m.type === 'undo') {
    state.steps.undo();
    state.saver.dropRef(m.step);
    state.clips?.drop(m.step);
    state.worker.postMessage({ type: 'undo', step: m.step });
    state.lastTrack = null;
    renderStepLine();
  } else if (m.type === 'activate') {
    if (state.steps.activate(m.step)) {
      state.clips?.stop();
      state.worker.postMessage({ type: 'activate', step: m.step });
      state.lastTrack = null;
      log('step-activated', { step: m.step });
      renderStepLine();
    }
  } else if (m.type === 'save') {
    saveNow(m.title, true);
  } else if (m.type === 'end') {
    finish('ended-by-helper');
  }
}

// ---- tracking results ----
function onWorker(m) {
  if (m.type === 'ready') {
    state.workerReady = true;
    log('tracker-ready');
    if (state.waitingPins.length) { for (const p of state.waitingPins) state.worker.postMessage(p); state.waitingPins = []; }
    return;
  }
  if (m.type === 'pinned') {
    state.steps.pinned(m.step, m.ok);
    if (m.ok) {
      state.lastFrameId = m.frameId;
      keepReference(m);
      log('arrow-locked', { step: m.step, score: m.score });
    } else {
      state.clips?.drop(m.step);
      log('arrow-failed', { step: m.step });
    }
    state.session?.send(P.pinned(m.step, m.ok));
    renderStepLine();
    return;
  }
  if (m.type === 'track') {
    state.lastTrack = m;
    if (m.step !== state.steps.active) return;
    if (m.state === 'locked' && state.wasLost) { log('arrow-found-again', { step: m.step }); state.wasLost = false; }
    if (m.state === 'lost' && !state.wasLost) { log('arrow-lost', { step: m.step }); state.wasLost = true; }
    const now = performance.now();
    if (m.state !== state.lastSentState || now - state.lastSentTrack >= 100) {
      state.session?.send(P.track(m.step, m.state === 'idle' || m.state === 'error' ? 'searching' : m.state, m.x, m.y));
      state.lastSentTrack = now; state.lastSentState = m.state;
    }
    return;
  }
  if (m.type === 'error') log('tracker-error', m);
}

/** Saves the exact frame the arrow was placed in, as a JPEG, with where the arrow sits in it. */
function keepReference(m) {
  const img = state.pump?.frame(m.frameId);
  if (!img) return;
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  c.getContext('2d').putImageData(img, 0, 0);
  // The JPEG is made in the background; a save that comes first waits for it.
  state.saver.setRef(m.step, new Promise((resolve) => c.toBlob((blob) => resolve(blob ? { ref: blob, refW: img.width, refH: img.height, anchor: { x: m.x, y: m.y } } : null), 'image/jpeg', 0.85)));
}

function renderStepLine() {
  const n = state.steps.count;
  $('stepbar').hidden = n === 0;
  if (n) $('stepline').textContent = `Step ${state.steps.active ?? n} of ${n}`;
}

// ---- saving ----
/** Saves (or updates) this call's guide. title: the helper's name for it; omitted when the call ends. */
async function saveNow(title, reply) {
  const ready = state.steps.list.filter((s) => s.state === 'ready').map((s) => s.n);
  try {
    const r = await state.saver.save({
      title, fallbackTitle: autoTitle(link.name), steps: ready,
      stopClips: () => state.clips?.stop(), clipFor: (n) => state.clips?.clip(n),
    });
    if (!r) return;
    log('guide-saved', { title: r.title, steps: r.count });
    if (reply) state.session?.send(P.saved(r.title, r.count));
    $('saved-title').textContent = `Saved: ${r.title}`;
    if (!state.ended) { $('phone-toast').textContent = `Saved: ${r.title}`; $('phone-toast').hidden = false; setTimeout(() => { $('phone-toast').hidden = true; }, 4000); }
  } catch (e) {
    log('save-error', { message: String(e) });
  }
}

async function finish(why) {
  if (state.ended) return;
  state.ended = true;
  log('call-ended', { why, steps: state.steps.count });
  // Always save at the end: it keeps steps added since the last Save and the last voice clip.
  if (state.steps.count > 0) await saveNow(undefined, false);
  stopEverything();
  if (state.saver.saved) show('saved');
  else { $('ended-title').textContent = 'The call has ended.'; show('ended'); }
}

function stopEverything() {
  state.pump?.stop();
  try { state.session?.close(); } catch { /* closed */ }
  state.stream?.getTracks().forEach((t) => t.stop());
  state.wakeLock?.release?.().catch(() => {});
}

// ---- drawing ----
function drawLoop(now) {
  if (state.ended) return;
  const v = $('video');
  if (!state.pump && state.workerReady && v.videoWidth) {
    state.pump = new FramePump(v, state.worker);
    state.pump.start();
  }
  const canvas = $('overlay');
  const ctx = fitCanvas(canvas);
  const m = state.lastTrack;
  const active = state.steps.active;
  const showArrow = m && active && m.step === active && m.state === 'locked' && v.videoWidth;
  if (showArrow) {
    const p = videoToScreen(fromNorm(m, v.videoWidth, v.videoHeight), v.videoWidth, v.videoHeight, canvas.clientWidth, canvas.clientHeight, 'cover');
    drawArrow(ctx, { x: p.x, y: p.y, step: active, pulseT: now });
  }
  const lost = m && active && m.step === active && m.state === 'lost';
  $('notice').hidden = !lost;
  if (lost) $('notice').textContent = `Point at ${OBJECT_WORD} again`;
  requestAnimationFrame(drawLoop);
}
