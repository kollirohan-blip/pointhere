import { applyH } from '../geom.js';

const MAX_LK_POINTS = 150;
const MIN_START_FEATURES = 25;
const MIN_LK_SURVIVORS = 10;
const MIN_LK_INLIERS = 10;
const ORB_RATIO = 0.75;
const TRACKER_ORB_FEATURES = 600;
const RECOG_ORB_FEATURES = 1000;
const NEAR_FEATURES = 30; // reference features nearest the anchor
const MIN_NEAR_SUPPORT = 0.28; // share of them that must match: same remote measured >= 0.37, a different one <= 0.20

/**
 * Gaussian blur (sigma 1.2) followed by CLAHE (clip 2.0, 8x8 tiles).
 * Caller owns and must delete the returned Mat.
 */
export function preprocess(cv, gray) {
  const blurred = new cv.Mat();
  const out = new cv.Mat();
  const clahe = new cv.CLAHE(2.0, new cv.Size(8, 8));
  try {
    cv.GaussianBlur(gray, blurred, new cv.Size(0, 0), 1.2, 1.2);
    clahe.apply(blurred, out);
    return out;
  } finally {
    blurred.delete();
    clahe.delete();
  }
}

/**
 * Binary mask with 0 on glare pixels (>245, dilated 3 px) and 255 elsewhere.
 * Caller owns and must delete the returned Mat.
 */
export function glareMask(cv, gray) {
  const glare = new cv.Mat();
  const dilated = new cv.Mat();
  const out = new cv.Mat();
  const kernel = cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(7, 7));
  try {
    cv.threshold(gray, glare, 245, 255, cv.THRESH_BINARY);
    cv.dilate(glare, dilated, kernel);
    cv.bitwise_not(dilated, out);
    return out;
  } finally {
    glare.delete();
    dilated.delete();
    kernel.delete();
  }
}

/**
 * Finds `patch` inside a search window around `hint` using TM_CCOEFF_NORMED.
 * Retries once at 2x radius. Rejects flat patches (std < 8) or scores < 0.6.
 */
export function locatePatch(cv, frame, patch, hint, radius) {
  const mean = new cv.Mat();
  const std = new cv.Mat();
  let patchStd = 0;
  try {
    cv.meanStdDev(patch, mean, std);
    patchStd = std.data64F[0];
  } finally {
    mean.delete();
    std.delete();
  }
  if (patchStd < 8) return null;

  const search = (r) => {
    const pw = patch.cols;
    const ph = patch.rows;
    const x0 = Math.max(0, Math.floor(hint.x - r - pw / 2));
    const y0 = Math.max(0, Math.floor(hint.y - r - ph / 2));
    const x1 = Math.min(frame.cols, Math.ceil(hint.x + r + pw / 2));
    const y1 = Math.min(frame.rows, Math.ceil(hint.y + r + ph / 2));
    const w = x1 - x0;
    const h = y1 - y0;
    if (w < pw || h < ph) return null;

    const roi = frame.roi(new cv.Rect(x0, y0, w, h));
    const res = new cv.Mat();
    try {
      cv.matchTemplate(roi, patch, res, cv.TM_CCOEFF_NORMED);
      const mm = cv.minMaxLoc(res);
      if (mm.maxVal < 0.6) return null;
      return {
        x: x0 + mm.maxLoc.x + pw / 2,
        y: y0 + mm.maxLoc.y + ph / 2,
        score: mm.maxVal,
      };
    } finally {
      roi.delete();
      res.delete();
    }
  };

  return search(radius) ?? search(radius * 2);
}

/**
 * Canny (60, 150) edge outline on blurred reference, dilated once.
 */
export function edgeOutline(cv, refGray) {
  const blurred = new cv.Mat();
  const edges = new cv.Mat();
  const dilated = new cv.Mat();
  const kernel = cv.Mat.ones(3, 3, cv.CV_8U);
  try {
    cv.GaussianBlur(refGray, blurred, new cv.Size(0, 0), 1.2, 1.2);
    cv.Canny(blurred, edges, 60, 150);
    cv.dilate(edges, dilated, kernel);
    return {
      w: refGray.cols,
      h: refGray.rows,
      data: new Uint8Array(dilated.data),
    };
  } finally {
    blurred.delete();
    edges.delete();
    dilated.delete();
    kernel.delete();
  }
}

function invertH(H) {
  const [a, b, c, d, e, f, g, h, i] = H;
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const D = -(b * i - c * h);
  const E = a * i - c * g;
  const F = -(a * h - b * g);
  const G = b * f - c * e;
  const Hc = -(a * f - c * d);
  const I = a * e - b * d;
  const det = a * A + b * B + c * C;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return null;
  const inv = 1 / det;
  return [A * inv, D * inv, G * inv, B * inv, E * inv, Hc * inv, C * inv, F * inv, I * inv];
}

function det2x2(H) {
  const s = H[8];
  if (!Number.isFinite(s) || Math.abs(s) < 1e-6) return NaN;
  return (H[0] * H[4] - H[1] * H[3]) / (s * s);
}

function isSaneH(H, w, h, minDet = 0.2, maxDet = 5) {
  if (!H || H.length !== 9) return false;
  for (let i = 0; i < 9; i++) {
    if (!Number.isFinite(H[i])) return false;
  }
  const det = det2x2(H);
  if (!Number.isFinite(det) || det < minDet || det > maxDet) return false;

  const refCorners = [
    { x: 0, y: 0 },
    { x: w, y: 0 },
    { x: w, y: h },
    { x: 0, y: h },
  ];
  const warped = [];
  for (const p of refCorners) {
    const denom = H[6] * p.x + H[7] * p.y + H[8];
    if (denom <= 0.1 * Math.abs(H[8]) || !Number.isFinite(denom)) return false;
    warped.push(applyH(H, p));
  }

  for (let i = 0; i < 4; i++) {
    const a = warped[i];
    const b = warped[(i + 1) % 4];
    const c = warped[(i + 2) % 4];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (!Number.isFinite(cross) || cross <= 1) return false;
  }
  return true;
}

function ptsToMat(cv, pts) {
  const arr = new Float32Array(pts.length * 2);
  for (let i = 0; i < pts.length; i++) {
    arr[i * 2] = pts[i].x;
    arr[i * 2 + 1] = pts[i].y;
  }
  return cv.matFromArray(pts.length, 1, cv.CV_32FC2, arr);
}

function detectOrb(cv, orb, gray, useGlareMask = true) {
  const kp = new cv.KeyPointVector();
  const desc = new cv.Mat();
  const mask = useGlareMask ? glareMask(cv, gray) : new cv.Mat();
  try {
    orb.detectAndCompute(gray, mask, kp, desc);
    const pts = [];
    for (let i = 0; i < kp.size(); i++) {
      const p = kp.get(i).pt;
      pts.push({ x: p.x, y: p.y });
    }
    return { pts, desc };
  } finally {
    kp.delete();
    mask.delete();
  }
}

function ratioMatchOrb(cv, bf, srcPts, srcDesc, dstPts, dstDesc, ratioThresh = ORB_RATIO) {
  if (srcDesc.rows < 2 || dstDesc.rows < 2) return { src: [], dst: [], qi: [] };
  const matches = new cv.DMatchVectorVector();
  try {
    bf.knnMatch(srcDesc, dstDesc, matches, 2);
    const src = [];
    const dst = [];
    const qi = [];
    for (let i = 0; i < matches.size(); i++) {
      const pair = matches.get(i);
      if (pair.size() < 2) {
        pair.delete();
        continue;
      }
      const m0 = pair.get(0);
      const m1 = pair.get(1);
      if (m0.distance < ratioThresh * m1.distance) {
        src.push(srcPts[m0.queryIdx]);
        dst.push(dstPts[m0.trainIdx]);
        qi.push(m0.queryIdx);
      }
      pair.delete();
    }
    return { src, dst, qi };
  } finally {
    matches.delete();
  }
}

function fitHomography(cv, srcPts, dstPts, ransacThresh = 4.0, method = cv.RANSAC) {
  const srcMat = ptsToMat(cv, srcPts);
  const dstMat = ptsToMat(cv, dstPts);
  const mask = new cv.Mat();
  const Hmat = cv.findHomography(srcMat, dstMat, method, ransacThresh, mask);
  try {
    if (Hmat.empty()) return null;
    const H = Array.from(Hmat.data64F);
    let inliers = 0;
    const inlierMask = mask.data;
    for (let i = 0; i < inlierMask.length; i++) {
      if (inlierMask[i]) inliers++;
    }
    return { H, inliers, mask: new Uint8Array(inlierMask) };
  } finally {
    srcMat.delete();
    dstMat.delete();
    mask.delete();
    Hmat.delete();
  }
}

/**
 * Fits the motion of whatever the anchor sits on, not whatever fills most of the frame.
 * RANSAC runs on the pairs nearest the anchor first; then every pair that agrees with that
 * motion joins, and the homography is refit on all of them.
 */
function fitLocal(cv, refPts, curPts, anchor, thresh = 4.0) {
  const n = refPts.length;
  if (n < 8) return null;
  const order = refPts.map((p, i) => [(p.x - anchor.x) ** 2 + (p.y - anchor.y) ** 2, i]).sort((a, b) => a[0] - b[0]).map((e) => e[1]);
  const k = Math.min(n, Math.max(20, Math.round(n * 0.4)));
  const near = order.slice(0, k);
  const first = fitHomography(cv, near.map((i) => refPts[i]), near.map((i) => curPts[i]), thresh);
  if (!first) return null;
  const agree = (H) => {
    const mask = new Uint8Array(n);
    let count = 0;
    for (let i = 0; i < n; i++) {
      const q = applyH(H, refPts[i]);
      if (Math.hypot(q.x - curPts[i].x, q.y - curPts[i].y) <= thresh) { mask[i] = 1; count++; }
    }
    return { mask, count };
  };
  let H = first.H;
  let { mask, count } = agree(H);
  if (count >= 8) {
    const idx = [];
    for (let i = 0; i < n; i++) if (mask[i]) idx.push(i);
    const refit = fitHomography(cv, idx.map((i) => refPts[i]), idx.map((i) => curPts[i]), thresh, 0);
    if (refit && refit.H.every(Number.isFinite)) {
      const again = agree(refit.H);
      if (again.count >= count) { H = refit.H; mask = again.mask; count = again.count; }
    }
  }
  return { H, inliers: count, mask };
}

function detectBoxFeatures(cv, gftt, gray, center, side) {
  const x0 = Math.max(0, Math.round(center.x - side / 2));
  const y0 = Math.max(0, Math.round(center.y - side / 2));
  const x1 = Math.min(gray.cols, Math.round(center.x + side / 2));
  const y1 = Math.min(gray.rows, Math.round(center.y + side / 2));
  if (x1 - x0 < 8 || y1 - y0 < 8) return [];

  const mask = cv.Mat.zeros(gray.rows, gray.cols, cv.CV_8UC1);
  const roi = mask.roi(new cv.Rect(x0, y0, x1 - x0, y1 - y0));
  const kp = new cv.KeyPointVector();
  try {
    roi.setTo(new cv.Scalar(255));
    gftt.detect(gray, kp, mask);
    const pts = [];
    const n = Math.min(kp.size(), MAX_LK_POINTS);
    for (let i = 0; i < n; i++) {
      const p = kp.get(i).pt;
      pts.push({ x: p.x, y: p.y });
    }
    return pts;
  } finally {
    roi.delete();
    mask.delete();
    kp.delete();
  }
}

/**
 * Tracks a tapped anchor across frames using pyramidal LK + RANSAC homography,
 * periodically re-anchoring against the reference with ORB.
 */
export class StepTracker {
  constructor(cv, opts = {}) {
    const { reanchorEvery = 15, lostAfterMs = 500, region = 0.45 } = opts ?? {};
    this._cv = cv;
    this._reanchorEvery = reanchorEvery;
    this._lostAfterMs = lostAfterMs;
    this._region = region;

    this._gftt = new cv.GFTTDetector(MAX_LK_POINTS, 0.01, 6);
    this._orb = new cv.ORB(TRACKER_ORB_FEATURES);
    this._bf = new cv.BFMatcher(cv.NORM_HAMMING, false);
    this._lkWin = new cv.Size(21, 21);
    this._lkTerm = new cv.TermCriteria(cv.TermCriteria_COUNT | cv.TermCriteria_EPS, 30, 0.01);

    this._ref = null;
    this._refPtsOrb = null;
    this._refDescOrb = null;
    this._prevFrame = null;
    this._anchor = null;
    this._refPts = [];
    this._prevPts = [];
    this._H = null;
    this._frameIdx = 0;
    this._lastLockedMs = 0;
    this._locked = false;
  }

  _clearState() {
    if (this._ref) { this._ref.delete(); this._ref = null; }
    if (this._refDescOrb) { this._refDescOrb.delete(); this._refDescOrb = null; }
    if (this._prevFrame) { this._prevFrame.delete(); this._prevFrame = null; }
    this._refPtsOrb = null;
    this._anchor = null;
    this._refPts = [];
    this._prevPts = [];
    this._H = null;
    this._frameIdx = 0;
    this._lastLockedMs = 0;
    this._locked = false;
  }

  start(frame, anchor, tMs) {
    this._clearState();
    const cv = this._cv;
    const side = this._region * frame.cols;
    const pts = detectBoxFeatures(cv, this._gftt, frame, anchor, side);
    if (pts.length < MIN_START_FEATURES) return false;

    const orbData = detectOrb(cv, this._orb, frame, true);
    this._ref = frame.clone();
    this._prevFrame = frame.clone();
    this._refPtsOrb = orbData.pts;
    this._refDescOrb = orbData.desc;
    this._anchor = { x: anchor.x, y: anchor.y };
    this._refPts = pts.slice();
    this._prevPts = pts.slice();
    this._H = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    this._frameIdx = 0;
    this._lastLockedMs = tMs;
    this._locked = true;
    return true;
  }

  _trackLK(frame) {
    if (!this._locked || this._prevPts.length < MIN_LK_SURVIVORS) return null;
    const cv = this._cv;
    const p0 = ptsToMat(cv, this._prevPts);
    const p1 = new cv.Mat();
    const status = new cv.Mat();
    const err = new cv.Mat();
    try {
      cv.calcOpticalFlowPyrLK(this._prevFrame, frame, p0, p1, status, err, this._lkWin, 3, this._lkTerm);
      const st = status.data;
      const nextData = p1.data32F;
      const survRef = [];
      const survCur = [];
      const w = frame.cols;
      const h = frame.rows;
      for (let i = 0; i < st.length; i++) {
        if (!st[i]) continue;
        const x = nextData[i * 2];
        const y = nextData[i * 2 + 1];
        if (x >= 0 && x < w && y >= 0 && y < h && Number.isFinite(x) && Number.isFinite(y)) {
          survRef.push(this._refPts[i]);
          survCur.push({ x, y });
        }
      }
      if (survRef.length < MIN_LK_SURVIVORS) return null;

      const fit = fitLocal(cv, survRef, survCur, this._anchor, 4.0);
      if (!fit || fit.inliers < MIN_LK_INLIERS) return null;
      if (!isSaneH(fit.H, this._ref.cols, this._ref.rows, 0.1, 10)) return null;

      const inlierRef = [];
      const inlierCur = [];
      for (let i = 0; i < fit.mask.length; i++) {
        if (fit.mask[i]) {
          inlierRef.push(survRef[i]);
          inlierCur.push(survCur[i]);
        }
      }
      const share = fit.inliers / this._prevPts.length;
      return { H: fit.H, share, inlierRef, inlierCur };
    } finally {
      p0.delete();
      p1.delete();
      status.delete();
      err.delete();
    }
  }

  _reanchorOrb(frame) {
    if (!this._refDescOrb || this._refDescOrb.rows < 2) return null;
    const cv = this._cv;
    const curOrb = detectOrb(cv, this._orb, frame, true);
    try {
      const { src, dst } = ratioMatchOrb(
        cv,
        this._bf,
        this._refPtsOrb,
        this._refDescOrb,
        curOrb.pts,
        curOrb.desc,
        ORB_RATIO,
      );
      if (src.length < 15) return null;

      const fit = fitLocal(cv, src, dst, this._anchor, 4.0);
      if (!fit || fit.inliers < 15) return null;
      const ratio = fit.inliers / src.length;
      if (ratio < 0.35) return null;
      if (!isSaneH(fit.H, this._ref.cols, this._ref.rows, 0.1, 10)) return null;

      const Hinv = invertH(fit.H);
      if (!Hinv) return null;

      const curAnchor = applyH(fit.H, this._anchor);
      const scale = Math.min(2.0, Math.max(0.5, Math.sqrt(det2x2(fit.H))));
      const side = this._region * frame.cols * scale;
      const seededCur = detectBoxFeatures(cv, this._gftt, frame, curAnchor, side);

      const newRefPts = [];
      const newCurPts = [];
      for (const p of seededCur) {
        const rp = applyH(Hinv, p);
        if (rp.x >= 0 && rp.x < this._ref.cols && rp.y >= 0 && rp.y < this._ref.rows) {
          newRefPts.push(rp);
          newCurPts.push(p);
        }
      }
      if (newRefPts.length < MIN_LK_SURVIVORS) return null;
      return { H: fit.H, confidence: ratio, refPts: newRefPts, curPts: newCurPts };
    } finally {
      curOrb.desc.delete();
    }
  }

  update(frame, tMs) {
    if (!this._ref) return { state: 'lost', confidence: 0 };

    this._frameIdx++;
    const lk = this._trackLK(frame);
    const periodic = this._frameIdx % this._reanchorEvery === 0;
    const needOrb = !lk || lk.share < 0.5 || periodic;

    let locked = false;
    let H = null;
    let confidence = 0;

    if (needOrb) {
      const orb = this._reanchorOrb(frame);
      if (orb) {
        locked = true;
        H = orb.H;
        confidence = orb.confidence;
        this._refPts = orb.refPts;
        this._prevPts = orb.curPts;
      } else if (lk && lk.share >= 0.5) {
        locked = true;
        H = lk.H;
        confidence = lk.share;
        this._refPts = lk.inlierRef;
        this._prevPts = lk.inlierCur;
      }
    } else {
      locked = true;
      H = lk.H;
      confidence = lk.share;
      this._refPts = lk.inlierRef;
      this._prevPts = lk.inlierCur;
    }

    this._prevFrame.delete();
    this._prevFrame = frame.clone();

    if (locked) {
      this._locked = true;
      this._H = H;
      this._lastLockedMs = tMs;
      const pt = applyH(H, this._anchor);
      return { state: 'locked', x: pt.x, y: pt.y, confidence };
    }

    this._locked = false;
    const state = tMs - this._lastLockedMs >= this._lostAfterMs ? 'lost' : 'searching';
    return { state, confidence };
  }

  reference() {
    return this._ref;
  }

  dispose() {
    this._clearState();
    if (this._gftt) { this._gftt.delete(); this._gftt = null; }
    if (this._orb) { this._orb.delete(); this._orb = null; }
    if (this._bf) { this._bf.delete(); this._bf = null; }
    this._lkTerm = null;
    this._lkWin = null;
  }
}

/**
 * Matches a later frame against a stored reference frame using 1,000 ORB features,
 * ratio test, and geometric sanity checks on the homography.
 */
export class Recognizer {
  constructor(cv, refGray, anchor) {
    this._cv = cv;
    this._anchor = { x: anchor.x, y: anchor.y };
    this._refW = refGray.cols;
    this._refH = refGray.rows;
    this._orb = new cv.ORB(RECOG_ORB_FEATURES);
    this._bf = new cv.BFMatcher(cv.NORM_HAMMING, false);

    const { pts, desc } = detectOrb(cv, this._orb, refGray, true);
    this._refPts = pts;
    this._refDesc = desc;
    // The reference features closest to the anchor: they are on the object itself.
    this._near = new Set(pts.map((p, i) => [(p.x - anchor.x) ** 2 + (p.y - anchor.y) ** 2, i])
      .sort((a, b) => a[0] - b[0]).slice(0, NEAR_FEATURES).map((e) => e[1]));
  }

  match(frame) {
    if (!this._refDesc || this._refDesc.rows < 2) {
      return { ok: false, inliers: 0, ratio: 0 };
    }
    const cv = this._cv;
    const curOrb = detectOrb(cv, this._orb, frame, true);
    try {
      const { src, dst, qi } = ratioMatchOrb(
        cv,
        this._bf,
        this._refPts,
        this._refDesc,
        curOrb.pts,
        curOrb.desc,
        ORB_RATIO,
      );
      if (src.length < 20) {
        return { ok: false, inliers: 0, ratio: 0, support: 0 };
      }

      const fit = fitLocal(cv, src, dst, this._anchor, 4.0);
      if (!fit) {
        return { ok: false, inliers: 0, ratio: 0, support: 0 };
      }
      const ratio = fit.inliers / src.length;
      let nearHits = 0;
      for (let i = 0; i < qi.length; i++) if (fit.mask[i] && this._near.has(qi[i])) nearHits++;
      const support = nearHits / Math.max(1, this._near.size);
      if (fit.inliers < 20 || ratio < 0.35 || support < MIN_NEAR_SUPPORT || !isSaneH(fit.H, this._refW, this._refH, 0.2, 5)) {
        return { ok: false, inliers: fit.inliers, ratio, support };
      }

      return {
        ok: true,
        point: applyH(fit.H, this._anchor),
        H: fit.H,
        inliers: fit.inliers,
        ratio,
        support,
      };
    } finally {
      curOrb.desc.delete();
    }
  }

  dispose() {
    if (this._refDesc) { this._refDesc.delete(); this._refDesc = null; }
    if (this._orb) { this._orb.delete(); this._orb = null; }
    if (this._bf) { this._bf.delete(); this._bf = null; }
  }
}
