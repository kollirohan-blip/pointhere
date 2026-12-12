// Helper page (laptop): start a session, watch the relative's camera, tap to place arrows.
import '../sw-register.js';
import { hostSession } from '../net/session.js';
import { makeJoinLink, newSessionId } from '../net/link.js';
import { peerOpts, resolveRelay } from '../net/config.js';
import * as P from '../net/protocol.js';
import { screenToVideo, videoToScreen, fromNorm } from '../geom.js';
import { processSize } from '../vision/pump.js';
import { rgbaToGray, cutPatch } from '../vision/patch.js';
import { drawArrow, fitCanvas } from './arrow.js';
import { Steps } from './steps.js';
import { log, downloadLog } from '../log.js';

const $ = (id) => document.getElementById(id);
const show = (id) => { for (const s of ['setup', 'invite', 'call', 'ended']) $(s).hidden = s !== id; };

const REJOIN_MS = 60000; // long enough to read the intro again and tap Start
const state = {
  session: null, name: '', mic: null, steps: new Steps(), track: null, connectedAt: 0, links: 0,
  recordingUntil: 0, savedTitle: '', timer: 0, toastTimer: 0, device: '',
};
window.__ph = state; // read by the e2e test

$('name').value = localStorage.getItem('ph-name') || '';
$('relay').value = localStorage.getItem('ph-relay') || '';

// Triple-click the title for the test log.
$('brand').addEventListener('click', (e) => { if (e.detail === 3) downloadLog('pointhere-helper-log'); });

$('start').addEventListener('click', start);
$('name').addEventListener('keydown', (e) => { if (e.key === 'Enter') start(); });

async function start() {
  const name = $('name').value.trim();
  if (!name) { $('setup-msg').textContent = 'Type your name first, so they know it is you.'; $('name').focus(); return; }
  state.name = name;
  localStorage.setItem('ph-name', name);
  const relayText = $('relay').value.trim();
  if (relayText) localStorage.setItem('ph-relay', relayText); else localStorage.removeItem('ph-relay');
  $('start').disabled = true;
  $('setup-msg').textContent = 'Starting…';

  let turn = [];
  try { turn = await resolveRelay(relayText); } catch (e) {
    $('setup-msg').textContent = `The relay setting didn't work (${e.message}). Clear it to use Wi-Fi only.`;
    $('start').disabled = false; return;
  }
  try { state.mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
  catch { state.mic = null; } // they can still point; the status line says the mic is off

  const id = newSessionId();
  const opts = peerOpts();
  const s = hostSession({ id, iceServers: turn, peerOpts: opts });
  state.session = s;
  if (state.mic) s.answer(state.mic);

  s.on('open', () => {
    let link = makeJoinLink(location.href.split('#')[0].split('?')[0], { id, name, turn });
    if (opts) link = link.replace('join.html#', 'join.html?peer=local#');
    state.link = link;
    $('link').textContent = link;
    $('open-link').href = link;
    renderQr(link);
    show('invite');
    log('session-started', { id, relay: turn.length > 0, mic: !!state.mic });
  });
  s.on('connected', () => {
    $('wait-msg').textContent = 'They opened it. Waiting for their camera…';
    // Each phone page opens one link. A second one means they came back (a reload, or the
    // invite opened again), maybe before the old link was noticed closing: start the steps over.
    if (++state.links > 1) {
      clearTimeout(state.dropTimer); state.dropTimer = 0;
      state.steps = new Steps(); state.track = null; renderSteps(); updateStatus();
      toast(state.savedTitle ? 'They are back. Place the next steps again.' : 'They are back. Their phone restarted, so place the steps again.', 6000);
      log('rejoined');
    }
  });
  s.on('call', (remote) => onCall(remote));
  s.on('message', onMessage);
  s.on('closed', (why) => {
    log('connection-closed', { why });
    if (!state.connectedAt || state.dropTimer) return;
    // Give their phone a moment to come back (a reloaded page, a tab Safari closed in the background).
    $('status').textContent = 'Connection lost. Waiting for them to come back…';
    state.dropTimer = setTimeout(() => { state.dropTimer = 0; endCall('They left the call.'); }, REJOIN_MS);
  });
  s.on('error', (e) => {
    log('error', e);
    if (!state.connectedAt) {
      $('setup-msg').textContent = e.type === 'network' || e.type === 'server-error'
        ? 'Could not reach the connection service. Check the internet and try again.'
        : `Something went wrong starting the session (${e.type}). Try again.`;
      $('start').disabled = false; show('setup');
    }
  });
}

function renderQr(text) {
  try {
    const qr = window.qrcode(0, 'M');
    qr.addData(text); qr.make();
    $('qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  } catch { $('qr').textContent = ''; }
}

$('copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(state.link); $('copy').textContent = 'Copied'; }
  catch { getSelection().selectAllChildren($('link')); $('copy').textContent = 'Press Ctrl+C'; }
  setTimeout(() => { $('copy').textContent = 'Copy link'; }, 2000);
});

function onCall(remote) {
  if (state.dropTimer) { clearTimeout(state.dropTimer); state.dropTimer = 0; updateStatus(); } // their video is back
  const v = $('video');
  v.srcObject = remote;
  v.muted = false; // their voice
  v.play().catch(() => { v.muted = true; v.play(); toast('Click anywhere to hear them.', 4000); document.addEventListener('click', () => { v.muted = false; }, { once: true }); });
  if (!state.connectedAt) {
    state.connectedAt = performance.now();
    log('joined');
    show('call');
    $('end').hidden = false;
    state.timer = setInterval(updateStatus, 1000);
    updateStatus();
    requestAnimationFrame(drawLoop);
  }
}

function updateStatus() {
  if (state.dropTimer) return;
  const s = Math.floor((performance.now() - state.connectedAt) / 1000);
  const t = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  $('status').textContent = `Helping${state.device ? ` (${state.device})` : ''} · ${t} · ${state.mic ? 'mic on' : 'mic off'}`;
}

function onMessage(m) {
  if (m.type === 'hello') { state.device = m.device; updateStatus(); return; }
  if (m.type === 'end') { endCall(state.steps.count ? 'They ended the call. Your steps were saved on their phone.' : 'They ended the call.'); return; }
  if (m.type === 'track') { state.track = m; return; }
  if (m.type === 'pinned') {
    state.steps.pinned(m.step, m.ok);
    if (m.ok) { state.recordingUntil = performance.now() + 10000; log('arrow-locked', { step: m.step }); }
    else { toast("Couldn't lock on. Ask them to hold still, then tap again.", 5000); log('arrow-failed', { step: m.step }); }
    renderSteps();
    return;
  }
  if (m.type === 'saved') {
    state.savedTitle = m.title;
    $('saved-note').textContent = `Saved on their phone: ${m.title}`;
    $('saved-note').hidden = false;
    log('guide-saved', { title: m.title, steps: m.steps });
  }
}

// ---- tapping the video ----
$('stage').addEventListener('click', (e) => {
  const v = $('video');
  if (!v.videoWidth || !state.session) return;
  if (state.steps.list.some((x) => x.state === 'placing')) { toast('Placing the last step…', 1200); return; }
  const r = $('stage').getBoundingClientRect();
  const pt = screenToVideo({ x: e.clientX - r.left, y: e.clientY - r.top }, v.videoWidth, v.videoHeight, r.width, r.height, 'contain');
  if (!pt) return; // a tap on the black bars
  const { w, h } = processSize(v.videoWidth, v.videoHeight);
  const c = state.grab ||= document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(v, 0, 0, w, h);
  const gray = rgbaToGray(ctx.getImageData(0, 0, w, h).data);
  const nx = pt.x / v.videoWidth, ny = pt.y / v.videoHeight;
  const patch = cutPatch(gray, w, h, nx * w, ny * h, 40);
  const n = state.steps.add();
  state.session.send(P.pin(n, nx, ny, patch));
  state.track = null;
  log('arrow-placed', { step: n, x: nx, y: ny });
  renderSteps();
});

function renderSteps() {
  const ol = $('steps');
  ol.innerHTML = '';
  const recording = performance.now() < state.recordingUntil;
  for (const s of state.steps.list) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    if (state.steps.active === s.n) b.setAttribute('aria-current', 'step');
    b.innerHTML = `<span class="num">${s.n}</span><span class="state">${state.steps.label(s.n)}</span>`;
    if (recording && state.steps.active === s.n && s.n === state.steps.list.length) {
      const dot = document.createElement('span'); dot.className = 'rec'; dot.title = 'recording this step'; b.append(dot);
    }
    b.addEventListener('click', () => {
      if (state.steps.activate(s.n)) { state.session.send(P.activate(s.n)); state.track = null; log('step-activated', { step: s.n }); renderSteps(); }
    });
    li.append(b); ol.append(li);
  }
  $('no-steps').hidden = state.steps.list.length > 0;
  $('undo').disabled = !state.steps.canUndo;
  $('save').disabled = state.steps.count === 0;
}
setInterval(() => { if (state.connectedAt && performance.now() - state.recordingUntil < 1500) renderSteps(); }, 1000);

$('undo').addEventListener('click', () => {
  if (!state.steps.canUndo) return;
  const u = state.steps.undo();
  if (!u) return;
  state.session.send(P.undo(u.removed));
  if (u.activate) state.session.send(P.activate(u.activate));
  state.track = null;
  log('step-undone', { step: u.removed });
  renderSteps();
});

$('save').addEventListener('click', () => {
  $('title').value = state.savedTitle || '';
  $('save-dialog').showModal();
  $('title').focus();
});
$('save-dialog').addEventListener('close', () => {
  if ($('save-dialog').returnValue !== 'ok') return;
  const title = $('title').value.trim().slice(0, 60);
  if (!title) return;
  state.session.send(P.save(title));
  $('saved-note').textContent = 'Saving on their phone…'; $('saved-note').hidden = false;
});

$('end').addEventListener('click', () => {
  state.session?.send(P.end());
  setTimeout(() => endCall(state.steps.count ? 'Your steps were saved on their phone.' : 'No steps were placed.'), 300);
});

$('again').addEventListener('click', () => location.reload());

// Closing the tab mid-call: tell the phone, so it saves the steps right away.
addEventListener('pagehide', () => { if (state.session) state.session.send(P.end()); });

function endCall(msg) {
  if (!state.session) return;
  log('call-ended', { steps: state.steps.count, seconds: Math.round((performance.now() - state.connectedAt) / 1000) });
  clearInterval(state.timer);
  clearTimeout(state.dropTimer); state.dropTimer = 0;
  try { state.session.close(); } catch { /* already closed */ }
  state.session = null;
  state.mic?.getTracks().forEach((t) => t.stop());
  $('end').hidden = true;
  $('status').textContent = 'Call ended';
  $('ended-msg').textContent = state.savedTitle ? `Saved on their phone: ${state.savedTitle}` : msg;
  show('ended');
}

function toast(text, ms) {
  const t = $('toast');
  t.textContent = text; t.hidden = false;
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

// ---- where the arrow is on their screen ----
function drawLoop(now) {
  if (!state.session) return;
  const canvas = $('overlay');
  const ctx = fitCanvas(canvas);
  const v = $('video');
  const m = state.track;
  if (m && m.state === 'locked' && v.videoWidth && m.step === state.steps.active) {
    const p = videoToScreen(fromNorm(m, v.videoWidth, v.videoHeight), v.videoWidth, v.videoHeight, canvas.clientWidth, canvas.clientHeight, 'contain');
    drawArrow(ctx, { x: p.x, y: p.y, step: m.step, pulseT: now });
  }
  $('hint').hidden = state.steps.list.length > 0;
  requestAnimationFrame(drawLoop);
}
