// Replay a saved guide with no call: point at the device, the arrows come back with the helper's voice.
import '../sw-register.js';
import { getGuide } from '../store/guides.js';
import { videoToScreen, fromNorm, fitRect } from '../geom.js';
import { FramePump } from '../vision/pump.js';
import { drawArrow, fitCanvas } from './arrow.js';
import { log } from '../log.js';

const $ = (id) => document.getElementById(id);
const SCREENS = ['intro', 'missing', 'denied', 'live', 'done'];
const show = (id) => { for (const s of SCREENS) $(s).hidden = s !== id; };

const id = new URLSearchParams(location.hash.slice(1)).get('id');
const state = {
  guide: null, i: 0, worker: null, workerReady: false, pump: null, stream: null, lastRecog: null,
  heard: new Set(), outline: null, startedAt: 0, stepAt: 0, refs: [], wakeLock: null, recognized: new Set(),
};
window.__ph = state; // read by the e2e test

const worker = new Worker(new URL('../vision/worker.js', import.meta.url), { type: 'module' });
state.worker = worker;
worker.addEventListener('message', (e) => onWorker(e.data));
worker.postMessage({ type: 'init', cvUrl: new URL('../../vendor/opencv.js', import.meta.url).href });

(async () => {
  state.guide = id ? await getGuide(id).catch(() => null) : null;
  const g = state.guide;
  if (!g) { show('missing'); return; }
  $('g-title').textContent = g.title;
  $('g-sub').textContent = `${g.steps.length} step${g.steps.length === 1 ? '' : 's'}${g.helperName ? `, from ${g.helperName}` : ''}.`;
  document.title = `${g.title} · PointHere`;
  $('start').disabled = false;
})();

$('start').addEventListener('click', start);
$('retry').addEventListener('click', start);

async function start() {
  // Safari plays sound only after a tap: unlock the voice player now, while we have one.
  const voice = $('voice');
  voice.muted = true;
  voice.play().catch(() => {}).finally(() => { voice.pause(); voice.muted = false; });
  try {
    state.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
  } catch (e) {
    $('denied-msg').textContent = e.name === 'NotAllowedError' || e.name === 'SecurityError'
      ? "PointHere can't use the camera. Open Settings → Safari → Camera, choose Allow, then come back and tap Try again."
      : "PointHere couldn't start the camera. Close other apps that use the camera, then tap Try again.";
    show('denied');
    return;
  }
  const v = $('video');
  v.srcObject = state.stream;
  show('live');
  await v.play().catch(() => {});
  try { state.wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* not supported */ }
  state.startedAt = performance.now();
  log('replay-started', { title: state.guide.title, steps: state.guide.steps.length });
  await loadStep(0);
  requestAnimationFrame(drawLoop);
}

async function refPixels(step) {
  if (state.refs[state.i]) return state.refs[state.i];
  const bmp = await createImageBitmap(step.ref);
  const c = document.createElement('canvas');
  c.width = step.refW; c.height = step.refH;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  const img = ctx.getImageData(0, 0, c.width, c.height);
  state.refs[state.i] = { img, bmp };
  return state.refs[state.i];
}

async function loadStep(i) {
  state.i = i;
  state.lastRecog = null;
  state.outline = null;
  state.stepAt = performance.now();
  const step = state.guide.steps[i];
  const n = state.guide.steps.length;
  $('step-title').textContent = `Step ${i + 1} of ${n}`;
  $('next').textContent = i + 1 < n ? 'Done, next step' : 'Done';
  $('again').disabled = !step.clip;
  const { img } = await refPixels(step);
  const send = () => {
    worker.postMessage({ type: 'replay', step: i + 1, ref: { w: img.width, h: img.height, data: img.data }, anchor: step.anchor });
    worker.postMessage({ type: 'outline', ref: { w: img.width, h: img.height, data: img.data } });
  };
  if (state.workerReady) send(); else state.pendingSend = send;
}

function onWorker(m) {
  if (m.type === 'ready') {
    state.workerReady = true;
    if (state.pendingSend) { state.pendingSend(); state.pendingSend = null; }
    return;
  }
  if (m.type === 'outline') {
    const c = document.createElement('canvas');
    c.width = m.w; c.height = m.h;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(m.w, m.h);
    for (let i = 0; i < m.data.length; i++) if (m.data[i]) { const o = i * 4; img.data[o] = img.data[o + 1] = img.data[o + 2] = 255; img.data[o + 3] = 255; }
    ctx.putImageData(img, 0, 0);
    state.outline = c;
    return;
  }
  if (m.type === 'recog') {
    if (m.step !== state.i + 1) return;
    state.lastRecog = m;
    if (m.ok && !state.recognized.has(state.i)) {
      state.recognized.add(state.i);
      log('replay-step', { step: state.i + 1, secondsToFind: Math.round((performance.now() - state.stepAt) / 100) / 10 });
      if (!state.heard.has(state.i)) { state.heard.add(state.i); playClip(); }
    }
  }
}

function playClip() {
  const clip = state.guide.steps[state.i].clip;
  if (!clip) return;
  const voice = $('voice');
  if (voice.src) URL.revokeObjectURL(voice.src);
  voice.src = URL.createObjectURL(clip);
  voice.play().catch(() => {});
}

$('again').addEventListener('click', playClip);

$('next').addEventListener('click', async () => {
  $('voice').pause();
  if (state.i + 1 >= state.guide.steps.length) {
    log('replay-finished', { seconds: Math.round((performance.now() - state.startedAt) / 1000), found: state.recognized.size });
    state.pump?.stop();
    state.stream?.getTracks().forEach((t) => t.stop());
    $('done-sub').textContent = state.guide.title;
    show('done');
    return;
  }
  await loadStep(state.i + 1);
});

$('photo').addEventListener('click', async () => {
  const step = state.guide.steps[state.i];
  const { bmp } = await refPixels(step);
  const c = $('photo-canvas');
  $('photo-view').hidden = false;
  const w = c.clientWidth || innerWidth;
  const h = Math.round(w * step.refH / step.refW);
  const dpr = Math.min(3, devicePixelRatio || 1);
  c.width = w * dpr; c.height = h * dpr; c.style.height = h + 'px';
  const ctx = c.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.drawImage(bmp, 0, 0, w, h);
  drawArrow(ctx, { x: step.anchor.x * w, y: step.anchor.y * h, step: state.i + 1, boxW: w, boxH: h });
});
$('back').addEventListener('click', () => { $('photo-view').hidden = true; });

function drawLoop(now) {
  if ($('live').hidden) return;
  const v = $('video');
  if (!state.pump && state.workerReady && v.videoWidth) { state.pump = new FramePump(v, worker); state.pump.start(); }
  const canvas = $('overlay');
  const ctx = fitCanvas(canvas);
  const W = canvas.clientWidth, H = canvas.clientHeight;
  const m = state.lastRecog;
  const locked = m && m.ok && m.state === 'locked';
  if (locked && v.videoWidth) {
    const p = videoToScreen(fromNorm(m, v.videoWidth, v.videoHeight), v.videoWidth, v.videoHeight, W, H, 'cover');
    drawArrow(ctx, { x: p.x, y: p.y, step: state.i + 1, pulseT: now });
  } else if (state.outline) {
    const r = fitRect(state.outline.width, state.outline.height, W, H, 'cover');
    ctx.globalAlpha = 0.3;
    ctx.drawImage(state.outline, r.x, r.y, r.w, r.h);
    ctx.globalAlpha = 1;
  }
  $('notice').hidden = !!locked;
  requestAnimationFrame(drawLoop);
}
