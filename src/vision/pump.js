// Feeds camera frames to the tracking worker, one at a time, and keeps the last 30 for reference photos.
export const PROCESS_LONG_SIDE = 480;

/** Processing size for a video: long side 480 px, aspect kept. */
export function processSize(vw, vh, long = PROCESS_LONG_SIDE) {
  const k = long / Math.max(vw, vh);
  return { w: Math.round(vw * k), h: Math.round(vh * k) };
}

export class FramePump {
  constructor(video, worker, { long = PROCESS_LONG_SIDE, keep = 30 } = {}) {
    this.video = video;
    this.worker = worker;
    this.long = long;
    this.keep = keep;
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.ring = new Map();
    this.nextId = 1;
    this.inFlight = false;
    this.running = false;
    this.callbacks = [];
    this.fps = 0;
    this._times = [];
    worker.addEventListener('message', (e) => {
      const m = e.data;
      if ((m.type === 'track' || m.type === 'recog') && typeof m.id === 'number') {
        this.inFlight = false;
        this._times.push(performance.now());
        while (this._times.length > 30) this._times.shift();
        if (this._times.length > 1) this.fps = (1000 * (this._times.length - 1)) / (this._times.at(-1) - this._times[0]);
        for (const cb of this.callbacks) cb(m);
      }
    });
  }

  onResult(cb) { this.callbacks.push(cb); }

  frame(id) { return this.ring.get(id); }

  start() {
    if (this.running) return;
    this.running = true;
    this._schedule();
  }

  stop() { this.running = false; }

  _schedule() {
    if (!this.running) return;
    const v = this.video;
    if (typeof v.requestVideoFrameCallback === 'function') v.requestVideoFrameCallback(() => this._tick());
    else requestAnimationFrame(() => this._tick());
  }

  _tick() {
    if (!this.running) return;
    const v = this.video;
    if (!this.inFlight && v.readyState >= 2 && v.videoWidth > 0) {
      const { w, h } = processSize(v.videoWidth, v.videoHeight, this.long);
      if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
      this.ctx.drawImage(v, 0, 0, w, h);
      const img = this.ctx.getImageData(0, 0, w, h);
      const id = this.nextId++;
      this.ring.set(id, img);
      this.ring.delete(id - this.keep);
      const copy = img.data.slice().buffer;
      this.inFlight = true;
      this.worker.postMessage({ type: 'frame', id, w, h, rgba: copy, t: performance.now() }, [copy]);
    }
    this._schedule();
  }
}
