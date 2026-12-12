// Saves the call's steps as one guide on the phone. Saves run one at a time; saving again updates
// the same guide (new steps, new title, the last voice clip) instead of making a second copy.
export class GuideSaver {
  constructor({ saveGuide, helperName }) {
    this.saveGuide = saveGuide;
    this.helperName = helperName;
    this.refs = new Map(); // step -> Promise<{ref, refW, refH, anchor} | null>
    this.id = null;
    this.title = null;
    this.createdAt = null;
    this.chain = Promise.resolve();
  }

  setRef(step, promise) { this.refs.set(step, promise); }
  dropRef(step) { this.refs.delete(step); }
  get saved() { return this.id !== null; }

  /**
   * steps: ready step numbers in order. title: the helper's name for it. fallbackTitle: used only if
   * the guide was never named (auto-save when the call ends). stopClips: finishes the running voice
   * clip. clipFor(n): that step's clip.
   */
  save({ title, fallbackTitle, steps, stopClips, clipFor }) {
    const run = async () => {
      if (stopClips) await stopClips();
      const parts = [];
      for (const n of steps) {
        const r = await this.refs.get(n);
        if (r) parts.push({ ...r, clip: clipFor(n) || null });
      }
      if (!parts.length) return null;
      const t = title || this.title || fallbackTitle;
      this.createdAt ??= Date.now();
      this.id = await this.saveGuide({ ...(this.id ? { id: this.id } : {}), title: t, helperName: this.helperName, createdAt: this.createdAt, steps: parts });
      this.title = t;
      return { id: this.id, title: t, count: parts.length };
    };
    const p = this.chain.then(run, run);
    this.chain = p.catch(() => {});
    return p;
  }
}
