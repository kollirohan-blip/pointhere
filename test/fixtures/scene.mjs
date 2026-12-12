// Synthetic scenes with known motion, for measuring tracking against exact truth.
// Frames are 480x270 grayscale ("processing pixels") unless opts.size says otherwise.
import { applyH } from '../../src/geom.js';

export const FRAME = { w: 480, h: 270 };
const REMOTE = { w: 200, h: 360 };

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A TV remote drawn with OpenCV. Different seeds give different layouts and labels. */
export function makeRemote(cv, seed) {
  const r = rng(seed * 7919 + 13);
  const jit = (v) => v + Math.round((r() - 0.5) * 6);
  const img = new cv.Mat(REMOTE.h, REMOTE.w, cv.CV_8UC1, new cv.Scalar(42));
  const light = new cv.Scalar(205), mid = new cv.Scalar(120), dark = new cv.Scalar(25);
  cv.rectangle(img, new cv.Point(2, 2), new cv.Point(REMOTE.w - 3, REMOTE.h - 3), new cv.Scalar(78), 3);
  const text = (s, x, y, scale = 0.33, color = dark) =>
    cv.putText(img, s, new cv.Point(x, y), cv.FONT_HERSHEY_SIMPLEX, scale, color, 1, cv.LINE_AA);
  const words = ['INPUT', 'MENU', 'HOME', 'BACK', 'INFO', 'GUIDE', 'MUTE', 'EXIT', 'SRC', 'SET', 'TV', 'APP'];
  const pick = () => words[Math.floor(r() * words.length)];
  const buttons = [];
  const roundBtn = (x, y, rad, label) => {
    cv.circle(img, new cv.Point(x, y), rad, light, -1, cv.LINE_AA);
    cv.circle(img, new cv.Point(x, y), rad, mid, 1, cv.LINE_AA);
    text(label, x - 4 * label.length + 1, y + 4, 0.36);
    buttons.push({ x, y, r: rad, label });
  };
  const rectBtn = (x, y, w, h, label) => {
    cv.rectangle(img, new cv.Point(x - w / 2, y - h / 2), new cv.Point(x + w / 2, y + h / 2), light, -1);
    cv.rectangle(img, new cv.Point(x - w / 2, y - h / 2), new cv.Point(x + w / 2, y + h / 2), mid, 1);
    text(label, x - 3.4 * label.length, y + 4, 0.3);
    buttons.push({ x, y, r: Math.min(w, h) / 2, label });
  };

  if (seed % 2 === 1) {
    // Layout A: INPUT button up top (button 0), power, d-pad, number grid.
    rectBtn(jit(100), jit(64), 54, 22, 'INPUT');
    roundBtn(jit(36), jit(30), 12, 'P');
    roundBtn(jit(164), jit(30), 12, pick().slice(0, 2));
    cv.circle(img, new cv.Point(100, 140), 42, mid, 2, cv.LINE_AA);
    roundBtn(100, 140, 15, 'OK');
    for (const [dx, dy, l] of [[0, -30, '^'], [0, 30, 'v'], [-30, 0, '<'], [30, 0, '>']]) text(l, 97 + dx, 145 + dy, 0.45, light);
    rectBtn(jit(40), jit(196), 46, 18, pick());
    rectBtn(jit(160), jit(196), 46, 18, pick());
    let d = 1;
    for (let row = 0; row < 4; row++) for (let col = 0; col < 3; col++) {
      roundBtn(jit(45 + col * 55), jit(238 + row * 30), 11, row === 3 ? ['*', '0', '#'][col] : String(d++));
    }
  } else {
    // Layout B: a big knob, rectangles in a 4x5 grid, a logo strip.
    rectBtn(jit(60), jit(36), 64, 22, pick());
    cv.circle(img, new cv.Point(140, 70), 34, light, 3, cv.LINE_AA);
    roundBtn(140, 70, 20, 'V');
    for (let row = 0; row < 5; row++) for (let col = 0; col < 4; col++) {
      rectBtn(jit(30 + col * 47), jit(140 + row * 38), 36, 24, pick().slice(0, 3 + (row + col) % 2));
    }
  }
  text('ACME', 80, 350, 0.42, light);
  return { img, buttons };
}

/** Solves the homography taking 4 source points to 4 destination points (row-major 3x3). */
export function homographyFrom4(src, dst) {
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i], { x: u, y: v } = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k];
      b[r] -= f * b[c];
    }
  }
  return [...b.map((v, i) => v / A[i][i]), 1];
}

/** Homography for the remote held at (cx, cy) with scale s, in-plane rotation and 3D tilt (degrees). */
export function poseH({ cx = FRAME.w / 2, cy = FRAME.h / 2, s = 0.62, rot = 0, yaw = 0, pitch = 0 }) {
  const rad = Math.PI / 180, F = 600, Z0 = 600;
  const corners = [{ x: 0, y: 0 }, { x: REMOTE.w, y: 0 }, { x: REMOTE.w, y: REMOTE.h }, { x: 0, y: REMOTE.h }];
  const dst = corners.map(({ x, y }) => {
    let X = (x - REMOTE.w / 2) * s, Y = (y - REMOTE.h / 2) * s, Z = 0;
    const cr = Math.cos(rot * rad), sr = Math.sin(rot * rad);
    [X, Y] = [X * cr - Y * sr, X * sr + Y * cr];
    const cyw = Math.cos(yaw * rad), syw = Math.sin(yaw * rad);
    [X, Z] = [X * cyw + Z * syw, -X * syw + Z * cyw];
    const cp = Math.cos(pitch * rad), sp = Math.sin(pitch * rad);
    [Y, Z] = [Y * cp - Z * sp, Y * sp + Z * cp];
    return { x: cx + (F * X) / (Z0 + Z), y: cy + (F * Y) / (Z0 + Z) };
  });
  return homographyFrom4(corners, dst);
}

/** Sweep timeline (frame indices): starts leaving, fully gone, starts returning, fully back. */
export const SWEEP = { out: 30, gone: 38, back: 58, home: 66 };

/** Per-frame homographies for a kind of hand-held motion. */
export function motionPath(kind, n, seed = 5) {
  const r = rng(seed);
  const ph = Array.from({ length: 6 }, () => r() * Math.PI * 2);
  const wob = (f, i, amp) => amp * (0.6 * Math.sin(f / 7.3 + ph[i]) + 0.4 * Math.sin(f / 3.1 + ph[i + 1]));
  const out = [];
  for (let f = 0; f < n; f++) {
    const base = { cx: FRAME.w / 2 + wob(f, 0, 6), cy: FRAME.h / 2 + wob(f, 2, 6), rot: wob(f, 4, 2) };
    let pose = base;
    if (kind === 'tilt') pose = { ...base, yaw: 25 * Math.sin((2 * Math.PI * f) / 90), pitch: 8 * Math.sin((2 * Math.PI * f) / 70) };
    else if (kind === 'approach') pose = { ...base, s: 0.62 * (0.8 + (0.7 * f) / Math.max(1, n - 1)) };
    else if (kind === 'sweep') {
      // centered, slides out to the right, gone for 20 frames, slides back
      const out1 = SWEEP.out, gone = SWEEP.gone, back = SWEEP.back, home = SWEEP.home;
      const away = FRAME.w + 200;
      let cx = FRAME.w / 2;
      if (f >= out1 && f < gone) cx += ((f - out1 + 1) / 8) * (away - FRAME.w / 2);
      else if (f >= gone && f < back) cx = away;
      else if (f >= back && f < home) cx = away - ((f - back + 1) / 8) * (away - FRAME.w / 2);
      pose = { ...base, cx: cx + wob(f, 0, 6) };
    } else if (kind !== 'shake') throw new Error('unknown motion ' + kind);
    out.push(poseH(pose));
  }
  return out;
}


export const truth = (H, button) => applyH(H, { x: button.x, y: button.y });

/** Draws the remote into a frame through H, over a soft table background. */
export function makeFrame(cv, remote, H, opts = {}) {
  const size = opts.size || FRAME;
  const dsize = new cv.Size(size.w, size.h);
  const r = rng(opts.bgSeed || 3);
  const small = new cv.Mat(7, 12, cv.CV_8UC1);
  for (let i = 0; i < small.data.length; i++) small.data[i] = (opts.bg ?? 125) + Math.round((r() - 0.5) * 40);
  const frame = new cv.Mat();
  cv.resize(small, frame, dsize, 0, 0, cv.INTER_CUBIC);
  if (opts.busy) drawClutter(cv, frame, opts.busy);
  const Hm = cv.matFromArray(3, 3, cv.CV_64F, H);
  const warped = new cv.Mat(), mask = new cv.Mat();
  const ones = new cv.Mat(remote.img.rows, remote.img.cols, cv.CV_8UC1, new cv.Scalar(255));
  cv.warpPerspective(remote.img, warped, Hm, dsize, cv.INTER_LINEAR, cv.BORDER_CONSTANT, new cv.Scalar(0));
  cv.warpPerspective(ones, mask, Hm, dsize, cv.INTER_NEAREST, cv.BORDER_CONSTANT, new cv.Scalar(0));
  warped.copyTo(frame, mask);
  if (opts.glare) {
    const c = applyH(H, { x: 62, y: 250 });
    cv.ellipse(frame, new cv.Point(Math.round(c.x), Math.round(c.y)), new cv.Size(16, 9), 30, 0, 360, new cv.Scalar(255), -1, cv.LINE_AA);
  }
  if (opts.blur) cv.GaussianBlur(frame, frame, new cv.Size(0, 0), opts.blur, opts.blur);
  if (opts.noise) {
    const nr = rng(opts.noiseSeed || 11);
    for (let i = 0; i < frame.data.length; i++) {
      const g = (nr() + nr() + nr() - 1.5) * opts.noise * 2;
      frame.data[i] = Math.max(0, Math.min(255, frame.data[i] + g));
    }
  }
  if (Number.isInteger(opts.stamp)) stampIndex(frame, opts.stamp);
  [small, Hm, warped, mask, ones].forEach((m) => m.delete());
  return frame;
}

/** A static, cluttered background (a patterned couch or a shelf) that does not move with the remote. */
function drawClutter(cv, frame, count) {
  const r = rng(77);
  const k = frame.cols / FRAME.w;
  for (let i = 0; i < count; i++) {
    const x = r() * frame.cols, y = r() * frame.rows, w = (6 + r() * 40) * k, h = (6 + r() * 30) * k;
    cv.rectangle(frame, new cv.Point(x, y), new cv.Point(x + w, y + h), new cv.Scalar(Math.round(r() * 255)), r() < 0.5 ? -1 : 2);
  }
}

/** 10-bit frame index as 12px black/white squares at the bottom-left, read back by the e2e test. */
export const STAMP = { bits: 10, cell: 12, x: 8, yFromBottom: 20 };
export function stampIndex(frame, index) {
  const y0 = frame.rows - STAMP.yFromBottom;
  for (let i = 0; i < STAMP.bits; i++) {
    const on = (index >> i) & 1;
    for (let y = y0; y < y0 + STAMP.cell; y++) for (let x = STAMP.x + i * STAMP.cell; x < STAMP.x + (i + 1) * STAMP.cell; x++) {
      frame.data[y * frame.cols + x] = on ? 255 : 0;
    }
  }
}
