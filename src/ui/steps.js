// The numbered steps of one call. Only one step is active (shown) at a time.
export class Steps {
  constructor() { this.list = []; this.active = null; }

  /** Adds a step that is waiting for the phone to lock on. Returns its number. */
  add() {
    const n = this.list.length + 1;
    this.list.push({ n, state: 'placing' });
    return n;
  }

  pinned(n, ok) {
    const s = this.list.find((x) => x.n === n);
    if (!s) return;
    if (ok) { s.state = 'ready'; this.active = n; }
    else this.list = this.list.filter((x) => x.n !== n).map((x, i) => ({ ...x, n: i + 1 }));
  }

  activate(n) {
    const s = this.list.find((x) => x.n === n);
    if (!s || s.state !== 'ready') return false;
    this.active = n;
    return true;
  }

  /** Removes the last step. Returns {removed, activate} (the step to show now), or null. */
  undo() {
    const last = this.list.pop();
    if (!last) return null;
    let activate = null;
    if (this.active === last.n || this.active === null) {
      const prev = [...this.list].reverse().find((x) => x.state === 'ready');
      this.active = prev ? prev.n : null;
      activate = this.active;
    } else activate = this.active;
    return { removed: last.n, activate };
  }

  get count() { return this.list.filter((x) => x.state === 'ready').length; }

  /** Undo waits while a step is placing, so a late answer from the phone can't land on a reused number. */
  get canUndo() { return this.list.length > 0 && !this.list.some((x) => x.state === 'placing'); }

  label(n) {
    const s = this.list.find((x) => x.n === n);
    if (!s) return '';
    if (s.state === 'placing') return 'placing…';
    return this.active === n ? 'showing now' : 'done';
  }
}
