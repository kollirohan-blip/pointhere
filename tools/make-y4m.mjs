// Writes a synthetic fake-camera video for Chrome (--use-file-for-fake-video-capture).
// node tools/make-y4m.mjs <out.y4m> <shake|tilt|approach|sweep> <seconds> [remoteSeed]
// Also writes <out>.truth.json: the true normalized position of button 0 in every frame.
import { openSync, writeSync, closeSync, writeFileSync } from 'node:fs';
import { loadCv } from '../test/fixtures/cv.mjs';
import { makeRemote, makeFrame, motionPath, truth, FRAME } from '../test/fixtures/scene.mjs';

const [out, kind = 'shake', seconds = '6', seedArg = '1'] = process.argv.slice(2);
if (!out) { console.error('usage: node tools/make-y4m.mjs <out.y4m> <kind> <seconds> [seed]'); process.exit(2); }
const W = 640, H = 360, FPS = 30, n = Math.round(+seconds * FPS);
const cv = await loadCv();
const remote = makeRemote(cv, +seedArg);
const path = motionPath(kind, n);
const k = W / FRAME.w; // scale the 480x270 homographies up to 640x360
const chroma = Buffer.alloc((W / 2) * (H / 2), 128);
const fd = openSync(out, 'w');
writeSync(fd, `YUV4MPEG2 W${W} H${H} F${FPS}:1 Ip A1:1 C420jpeg\n`);
const truths = [];
path.forEach((Hp, i) => {
  const Hs = [Hp[0] * k, Hp[1] * k, Hp[2] * k, Hp[3] * k, Hp[4] * k, Hp[5] * k, Hp[6], Hp[7], Hp[8]];
  const f = makeFrame(cv, remote, Hs, { size: { w: W, h: H }, stamp: i });
  writeSync(fd, 'FRAME\n'); writeSync(fd, Buffer.from(f.data)); writeSync(fd, chroma); writeSync(fd, chroma);
  f.delete();
  const t = truth(Hp, remote.buttons[0]);
  truths.push({ x: t.x / FRAME.w, y: t.y / FRAME.h });
});
closeSync(fd);
writeFileSync(out + '.truth.json', JSON.stringify({ kind, fps: FPS, frames: n, button: remote.buttons[0], r: remote.buttons[0].r / FRAME.w, truth: truths }));
remote.img.delete();
console.log(`wrote ${out}: ${n} frames ${W}x${H}`);
