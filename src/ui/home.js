// Home: saved guides as big tiles.
import '../sw-register.js';
import { listGuides, deleteGuide } from '../store/guides.js';

const $ = (id) => document.getElementById(id);

async function render() {
  let guides = [];
  try { guides = await listGuides(); } catch { guides = []; }
  const box = $('tiles');
  box.innerHTML = '';
  $('empty').hidden = guides.length > 0;
  $('lead').hidden = guides.length === 0;
  for (const g of guides) {
    const a = document.createElement('a');
    a.className = 'tile';
    a.href = `guide.html#id=${encodeURIComponent(g.id)}`;
    const img = document.createElement('img');
    img.alt = '';
    if (g.thumb) img.src = URL.createObjectURL(g.thumb);
    const text = document.createElement('div');
    text.style.flex = '1';
    const t = document.createElement('div'); t.className = 't'; t.textContent = g.title;
    const s = document.createElement('div'); s.className = 's';
    s.textContent = `${g.steps} step${g.steps === 1 ? '' : 's'}${g.helperName ? ` · from ${g.helperName}` : ''}`;
    text.append(t, s);
    const rm = document.createElement('button');
    rm.className = 'btn quiet'; rm.textContent = 'Remove'; rm.style.minHeight = '56px'; rm.style.padding = '0 14px';
    rm.addEventListener('click', async (e) => {
      e.preventDefault();
      if (confirm(`Remove "${g.title}" from this phone?`)) { await deleteGuide(g.id); render(); }
    });
    a.append(img, text, rm);
    box.append(a);
  }
}
render();
