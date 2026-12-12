// Checks the published site: a real call between a helper page and a phone page in headless Chrome,
// matched through the public PeerJS server (as on real phones), with the fake camera playing a remote.
// Run after each push: node tools/live-check.mjs [site URL]
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const L = process.env.LOCALAPPDATA;
const { chromium } = require(`${L}/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core`);
const root = fileURLToPath(new URL('..', import.meta.url));
const SITE = (process.argv[2] || 'https://kollirohan-blip.github.io/pointhere/').replace(/\/?$/, '/');
const CHROME = `${L}/ms-playwright/chromium-1234/chrome-win64/chrome.exe`;

const file = `${root}shots/shake.y4m`;
if (!existsSync(file)) execFileSync(process.execPath, [`${root}tools/make-y4m.mjs`, file, 'shake', '6'], { stdio: 'inherit' });
const truth = JSON.parse(readFileSync(file + '.truth.json', 'utf8'));

let failed = 0;
const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) failed++; return ok; };
const waitFor = async (page, fn, ms) => { try { await page.waitForFunction(fn, null, { timeout: ms, polling: 100 }); return true; } catch { return false; } };

// The fake camera stamps each frame's number in the bottom-left corner; read it to know where button 0 is.
const DECODE = `(img) => { let idx = 0; for (let i = 0; i < 10; i++) {
  const x = Math.round((8 + 12 * i + 6) / 640 * img.width), y = Math.round((360 - 20 + 6) / 360 * img.height);
  if (img.data[(y * img.width + x) * 4] > 128) idx |= 1 << i; } return idx; }`;

async function clickButton(helper) {
  const idx = await helper.evaluate(`(() => { const v = document.getElementById('video');
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
    const g = c.getContext('2d'); g.drawImage(v, 0, 0); return (${DECODE})(g.getImageData(0, 0, c.width, c.height)); })()`);
  const t = truth.truth[idx % truth.truth.length];
  const b = await helper.evaluate(() => { const v = document.getElementById('video'); const r = document.getElementById('stage').getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height, vw: v.videoWidth, vh: v.videoHeight }; });
  const k = Math.min(b.w / b.vw, b.h / b.vh);
  await helper.mouse.click(b.x + (b.w - b.vw * k) / 2 + t.x * b.vw * k, b.y + (b.h - b.vh * k) / 2 + t.y * b.vh * k);
}

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--headless=new', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist',
    '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${file}`,
    '--autoplay-policy=no-user-gesture-required'],
});
const errors = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const watch = (p, who) => { p.on('pageerror', (e) => errors.push(`${who}: ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error') errors.push(`${who}: ${m.text()}`); }); };
  const helper = await ctx.newPage(); watch(helper, 'helper');
  const t0 = Date.now();
  await helper.goto(SITE + 'help.html');
  await helper.fill('#name', 'Live check');
  await helper.click('#start');
  check(await waitFor(helper, () => window.__ph && window.__ph.link, 20000), 'helper gets an invite link from the public matchmaking server');
  const link = await helper.evaluate(() => window.__ph.link);
  check(link.startsWith(SITE + 'join.html#id=ph-'), `invite link points at the site (${link.split('#')[0]})`);

  const phone = await ctx.newPage(); watch(phone, 'phone');
  await phone.setViewportSize({ width: 390, height: 844 });
  await phone.goto(link);
  await phone.click('#start');
  check(await waitFor(helper, () => document.getElementById('video').videoWidth > 0 && !document.getElementById('call').hidden, 30000), 'call connects: helper sees the phone camera');
  check(await waitFor(phone, () => /^Connected to Live check$/.test(document.getElementById('who').textContent), 10000), 'phone says it is connected');
  const tl = Date.now();
  check(await waitFor(phone, () => window.__ph.workerReady && window.__ph.pump, 60000), 'phone loads the tracker from the site');
  console.log(`     tracker ready ${((Date.now() - tl) / 1000).toFixed(1)} s after connecting`);
  await helper.waitForTimeout(800);
  await clickButton(helper);
  check(await waitFor(helper, () => window.__ph.steps.active === 1, 8000), 'tap on the video: phone locks on and step 1 shows');
  check(await waitFor(helper, () => window.__ph.track && window.__ph.track.state === 'locked', 5000), 'helper sees where the phone draws the arrow');
  check(await waitFor(phone, () => navigator.serviceWorker && navigator.serviceWorker.controller, 15000), 'offline cache is active on the phone page');
  await helper.click('#end');
  check(await waitFor(phone, () => !document.getElementById('saved').hidden, 10000), 'ending the call saves the guide on the phone');
  console.log(`     whole check took ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  check(errors.length === 0, 'no console errors' + (errors.length ? ':\n  ' + errors.slice(0, 8).join('\n  ') : ''));
} finally {
  await browser.close();
}
console.log(failed ? `\n${failed} check(s) failed` : '\nLive site works');
process.exit(failed ? 1 : 0);
