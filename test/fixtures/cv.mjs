// Loads OpenCV.js in Node and resolves once its runtime is ready.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let ready;
export function loadCv() {
  if (!ready) {
    ready = (async () => {
      let cv = require('@techstark/opencv-js');
      if (cv instanceof Promise) cv = await cv;
      if (!cv.Mat) await new Promise((res) => { cv.onRuntimeInitialized = res; });
      return cv;
    })();
  }
  return ready;
}
