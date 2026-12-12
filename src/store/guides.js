// Saved guides on this phone (IndexedDB: database "pointhere" v1, store "guides", keyPath "id").
const DB = 'pointhere', STORE = 'guides';

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'id' }); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run(mode, fn) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const out = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(out && 'result' in out ? out.result : undefined);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

/** guide: {title, helperName, createdAt, steps: [{ref: Blob, refW, refH, anchor: {x, y}, clip: Blob|null}]} */
export async function saveGuide(guide) {
  const id = guide.id || `g-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  await run('readwrite', (s) => s.put({ ...guide, id }));
  try { await navigator.storage?.persist?.(); } catch { /* best effort */ }
  return id;
}

export async function listGuides() {
  const all = (await run('readonly', (s) => s.getAll())) || [];
  return all.map((g) => ({ id: g.id, title: g.title, helperName: g.helperName, createdAt: g.createdAt, steps: g.steps.length, thumb: g.steps[0]?.ref || null }))
    .sort((a, b) => b.createdAt - a.createdAt);
}

export async function getGuide(id) {
  return (await run('readonly', (s) => s.get(id))) || null;
}

export async function deleteGuide(id) {
  await run('readwrite', (s) => s.delete(id));
}
