// Gray conversion and the small patch the helper sends with each tap.

/** RGBA bytes to gray, with OpenCV's RGBA2GRAY weights. */
export function rgbaToGray(rgba) {
  const n = rgba.length >> 2, out = new Uint8Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) out[i] = Math.round(0.299 * rgba[j] + 0.587 * rgba[j + 1] + 0.114 * rgba[j + 2]);
  return out;
}

/** A size x size window around (cx, cy), slid inside the frame; ox, oy give the tap inside it. */
export function cutPatch(gray, w, h, cx, cy, size = 40) {
  const x0 = Math.max(0, Math.min(w - size, Math.round(cx - size / 2)));
  const y0 = Math.max(0, Math.min(h - size, Math.round(cy - size / 2)));
  const data = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) data.set(gray.subarray((y0 + y) * w + x0, (y0 + y) * w + x0 + size), y * size);
  return { w: size, h: size, data, ox: Math.round(cx) - x0, oy: Math.round(cy) - y0 };
}
