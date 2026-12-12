// Geometry shared by the pages and the vision worker. Pure functions, no DOM.

/** Maps a point through a row-major 3x3 homography. */
export function applyH(H, p) {
  const w = H[6] * p.x + H[7] * p.y + H[8];
  return { x: (H[0] * p.x + H[1] * p.y + H[2]) / w, y: (H[3] * p.x + H[4] * p.y + H[5]) / w };
}

/** Where a videoW x videoH frame lands inside a boxW x boxH element for CSS object-fit. */
export function fitRect(videoW, videoH, boxW, boxH, mode) {
  const sx = boxW / videoW, sy = boxH / videoH;
  const scale = mode === 'cover' ? Math.max(sx, sy) : Math.min(sx, sy);
  const w = videoW * scale, h = videoH * scale;
  return { x: (boxW - w) / 2, y: (boxH - h) / 2, w, h, scale };
}

export function videoToScreen(p, videoW, videoH, boxW, boxH, mode) {
  const r = fitRect(videoW, videoH, boxW, boxH, mode);
  return { x: r.x + p.x * r.scale, y: r.y + p.y * r.scale };
}

/** Returns null when the screen point is outside the visible video. */
export function screenToVideo(p, videoW, videoH, boxW, boxH, mode) {
  const r = fitRect(videoW, videoH, boxW, boxH, mode);
  const v = { x: (p.x - r.x) / r.scale, y: (p.y - r.y) / r.scale };
  if (v.x < 0 || v.y < 0 || v.x > videoW || v.y > videoH) return null;
  return v;
}

export const toNorm = (p, w, h) => ({ x: p.x / w, y: p.y / h });
export const fromNorm = (n, w, h) => ({ x: n.x * w, y: n.y * h });

/** An arrow that points at target from the side of the box with the most room. */
export function arrowPose(target, boxW, boxH, length = 90) {
  const room = [
    { dx: -1, dy: 0, space: target.x },
    { dx: 1, dy: 0, space: boxW - target.x },
    { dx: 0, dy: -1, space: target.y },
    { dx: 0, dy: 1, space: boxH - target.y },
  ].sort((a, b) => b.space - a.space)[0];
  const tail = { x: target.x + room.dx * length, y: target.y + room.dy * length };
  return { angle: Math.atan2(target.y - tail.y, target.x - tail.x), tail };
}
