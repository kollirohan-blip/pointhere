// Copies the browser builds of the libraries into vendor/. node tools/vendor.mjs
import { copyFileSync, mkdirSync } from 'node:fs';
const root = new URL('..', import.meta.url);
mkdirSync(new URL('vendor/', root), { recursive: true });
for (const [from, to] of [
  ['node_modules/peerjs/dist/peerjs.min.js', 'vendor/peerjs.min.js'],
  ['node_modules/@techstark/opencv-js/dist/opencv.js', 'vendor/opencv.js'],
  ['node_modules/qrcode-generator/dist/qrcode.js', 'vendor/qrcode.js'],
]) { copyFileSync(new URL(from, root), new URL(to, root)); console.log('copied', to); }
