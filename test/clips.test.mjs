// ClipRecorder with a stand-in MediaRecorder (Node has none): stop() finishes asynchronously, like the real one.
import { test } from 'node:test';
import assert from 'node:assert/strict';

class FakeRecorder {
  static isTypeSupported(t) { return t === 'audio/mp4'; }
  constructor(stream, opts) { this.mimeType = opts?.mimeType || ''; this.state = 'inactive'; }
  start() { this.state = 'recording'; }
  stop() {
    if (this.state === 'inactive') return;
    this.state = 'inactive';
    setTimeout(() => { this.ondataavailable?.({ data: new Blob(['voice'], { type: 'audio/mp4' }) }); this.onstop?.(); }, 20);
  }
}
globalThis.MediaRecorder = FakeRecorder;
globalThis.MediaStream = class { constructor(t) { this.t = t; } };
const { ClipRecorder } = await import('../src/audio/clips.js');
const remote = { getAudioTracks: () => [{}] };

test('a clip is kept for its step', async () => {
  const c = new ClipRecorder(remote);
  c.start(1);
  assert.ok(await c.stop());
  assert.ok(c.clip(1));
});

test('a clip dropped while it is still stopping does not come back', async () => {
  const c = new ClipRecorder(remote);
  c.start(1);
  const stopping = c.stop();
  c.drop(1); // step 1 undone before the recorder finished
  await stopping;
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(c.clip(1), null);
});

test('saving waits for a clip that is still finishing', async () => {
  const c = new ClipRecorder(remote);
  c.start(1);
  c.stop(); // e.g. the helper showed step 1 again
  await c.stop(); // what a save does: must wait for step 1's recorder
  assert.ok(c.clip(1), 'step 1 keeps its clip');
});
