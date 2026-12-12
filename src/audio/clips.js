// Records the helper's voice for each step: from when its arrow is placed until the next one, max 10 s.
export const MAX_CLIP_MS = 10000;

export function clipType() {
  if (typeof MediaRecorder === 'undefined') return null;
  for (const t of ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm']) if (MediaRecorder.isTypeSupported?.(t)) return t;
  return '';
}

export class ClipRecorder {
  constructor(remoteStream) {
    const tracks = remoteStream ? remoteStream.getAudioTracks() : [];
    this.stream = tracks.length ? new MediaStream(tracks) : null;
    this.type = clipType();
    this.clips = new Map();
    this.cur = null; // {step, rec, chunks, timer, done: Promise}
    this.stopping = new Set(); // recordings told to stop whose last data hasn't arrived yet
  }

  get available() { return !!(this.stream && this.type !== null); }

  start(step) {
    this.stop();
    if (!this.available) return;
    let rec;
    try { rec = this.type ? new MediaRecorder(this.stream, { mimeType: this.type }) : new MediaRecorder(this.stream); }
    catch { return; }
    const chunks = [];
    const cur = { step, rec, chunks, timer: 0, done: null, discard: false };
    cur.done = new Promise((resolve) => {
      rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      rec.onstop = () => {
        this.stopping.delete(cur);
        const blob = chunks.length ? new Blob(chunks, { type: rec.mimeType || this.type || 'audio/mp4' }) : null;
        if (blob && !cur.discard) this.clips.set(step, blob);
        resolve(cur.discard ? null : blob);
      };
    });
    rec.start(500);
    cur.timer = setTimeout(() => { if (rec.state !== 'inactive') rec.stop(); }, MAX_CLIP_MS);
    this.cur = cur;
  }

  /** Stops the running clip and waits for every clip still finishing. Resolves to the running clip's Blob, or null. */
  stop() {
    const cur = this.cur;
    const others = [...this.stopping].map((c) => c.done);
    if (!cur) return Promise.all(others).then(() => null);
    this.cur = null;
    clearTimeout(cur.timer);
    this.stopping.add(cur);
    if (cur.rec.state !== 'inactive') cur.rec.stop();
    return Promise.all([cur.done, ...others]).then(([blob]) => blob);
  }

  clip(step) { return this.clips.get(step) || null; }
  /** Forgets a step's clip (its arrow was undone or never locked on). */
  drop(step) {
    this.clips.delete(step);
    for (const c of this.stopping) if (c.step === step) c.discard = true;
    if (this.cur && this.cur.step === step) {
      const c = this.cur; this.cur = null; c.discard = true; clearTimeout(c.timer);
      try { if (c.rec.state !== 'inactive') c.rec.stop(); } catch { /* stopped */ }
    }
  }
}
