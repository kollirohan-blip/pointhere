// Draws one numbered arrow pointing at a spot. Sizes are CSS pixels; the caller scales ctx for devicePixelRatio.
import { arrowPose } from '../geom.js';

const RING = 28, DISC = 18, DARK = '#12161c', AMBER = '#ffc83d';

export function drawArrow(ctx, { x, y, step, pulseT = 0, boxW, boxH, ghost = false }) {
  const w = boxW ?? ctx.canvas.clientWidth, h = boxH ?? ctx.canvas.clientHeight;
  const pulse = 0.5 + 0.5 * Math.sin(pulseT * Math.PI * 2 / 1100);
  const { angle, tail } = arrowPose({ x, y }, w, h, 96);
  ctx.save();
  ctx.globalAlpha = ghost ? 0.45 : 1;
  // halo
  ctx.beginPath(); ctx.arc(x, y, RING + 6 + pulse * 8, 0, Math.PI * 2);
  ctx.strokeStyle = `rgba(255, 200, 61, ${0.35 + 0.4 * (1 - pulse)})`; ctx.lineWidth = 6; ctx.stroke();
  // ring: white with a dark outline so it reads on any background
  ctx.beginPath(); ctx.arc(x, y, RING, 0, Math.PI * 2);
  ctx.lineWidth = 11; ctx.strokeStyle = DARK; ctx.stroke();
  ctx.lineWidth = 6; ctx.strokeStyle = '#fff'; ctx.stroke();
  // shaft from the disc to the ring edge, then a head
  const ux = Math.cos(angle), uy = Math.sin(angle);
  const sx = tail.x + ux * DISC, sy = tail.y + uy * DISC;
  const ex = x - ux * (RING + 4), ey = y - uy * (RING + 4);
  const head = () => {
    ctx.beginPath(); ctx.moveTo(ex, ey);
    ctx.lineTo(ex - ux * 16 - uy * 11, ey - uy * 16 + ux * 11);
    ctx.lineTo(ex - ux * 16 + uy * 11, ey - uy * 16 - ux * 11); ctx.closePath();
  };
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex - ux * 10, ey - uy * 10);
  ctx.lineWidth = 12; ctx.strokeStyle = DARK; ctx.stroke();
  ctx.lineWidth = 7; ctx.strokeStyle = AMBER; ctx.stroke();
  head(); ctx.lineWidth = 5; ctx.strokeStyle = DARK; ctx.lineJoin = 'round'; ctx.stroke(); ctx.fillStyle = AMBER; ctx.fill();
  // numbered disc
  ctx.beginPath(); ctx.arc(tail.x, tail.y, DISC, 0, Math.PI * 2);
  ctx.fillStyle = DARK; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.font = '700 20px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(step), tail.x, tail.y + 1);
  ctx.restore();
}

/** Sizes a canvas to its element for crisp drawing and returns a ready 2D context in CSS pixels. */
export function fitCanvas(canvas) {
  const dpr = Math.min(3, globalThis.devicePixelRatio || 1);
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return ctx;
}
