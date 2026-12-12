// End-to-end check in headless Chrome: a real helper page and a real phone page in one browser,
// talking through a local PeerJS server, with Chrome's fake camera playing a synthetic remote.
// Run: node tools/e2e.mjs [shots dir]
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { serve } from './serve.mjs';

const require = createRequire(import.meta.url);
const { PeerServer } = require('peer');
const L = process.env.LOCALAPPDATA;
const { chromium } = require(`${L}/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core`);
const root = fileURLToPath(new URL('..', import.meta.url));
const shots = process.argv[2] || root + 'shots';
mkdirSync(shots, { recursive: true });
const BASE = 'http://127.0.0.1:4420/';
const CHROME = `${L}/ms-playwright/chromium-1234/chrome-win64/chrome.exe`;
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;

function y4m(kind, seconds) {
  const file = `${root}shots/${kind}.y4m`;
  if (!existsSync(file)) execFileSync(process.execPath, [`${root}tools/make-y4m.mjs`, file, kind, String(seconds)], { stdio: 'inherit' });
  return { file, truth: JSON.parse(readFileSync(file + '.truth.json', 'utf8')) };
}

let failed = 0;
const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) failed++; return ok; };
const waitFor = async (page, fn, ms, arg) => { try { await page.waitForFunction(fn, arg, { timeout: ms, polling: 100 }); return true; } catch { return false; } };

const server = serve(4420);
const peerServer = PeerServer({ port: 9000, path: '/ph' });
const profile = `${root}shots/profile`;
rmSync(profile, { recursive: true, force: true });

async function launch(videoFile) {
  return chromium.launchPersistentContext(profile, {
    executablePath: CHROME,
    viewport: { width: 1280, height: 800 },
    args: [
      '--headless=new', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist',
      '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
      `--use-file-for-fake-video-capture=${videoFile}`,
      '--autoplay-policy=no-user-gesture-required',
      '--disable-features=WebRtcHideLocalIpsWithMdns',
    ],
  });
}

const errors = [];
function watch(page, who) {
  page.on('pageerror', (e) => errors.push(`${who} pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${who} console: ${m.text()}`); });
}

// In-page: read the frame number the fake camera stamped in the bottom-left corner.
const DECODE = `(img) => {
  let idx = 0;
  for (let i = 0; i < 10; i++) {
    const x = Math.round((8 + 12 * i + 6) / 640 * img.width), y = Math.round((360 - 20 + 6) / 360 * img.height);
    const o = (y * img.width + x) * 4;
    if (img.data[o] > 128) idx |= 1 << i;
  }
  return idx;
}`;

async function helperClickAtTruth(helper, truth) {
  // Find which frame the helper is showing, then click button 0 in it.
  const idx = await helper.evaluate(`(() => {
    const v = document.getElementById('video');
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
    const g = c.getContext('2d'); g.drawImage(v, 0, 0);
    return (${DECODE})(g.getImageData(0, 0, c.width, c.height));
  })()`);
  const t = truth.truth[idx % truth.truth.length];
  const box = await helper.evaluate(() => {
    const v = document.getElementById('video'); const r = document.getElementById('stage').getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height, vw: v.videoWidth, vh: v.videoHeight };
  });
  const k = Math.min(box.w / box.vw, box.h / box.vh);
  const ox = (box.w - box.vw * k) / 2, oy = (box.h - box.vh * k) / 2;
  await helper.mouse.click(box.x + ox + t.x * box.vw * k, box.y + oy + t.y * box.vh * k);
  return idx;
}

try {
  const shake = y4m('shake', 6);
  let ctx = await launch(shake.file);

  // ---------- live call ----------
  const helper = ctx.pages()[0] || await ctx.newPage();
  watch(helper, 'helper');
  await helper.goto(BASE + 'help.html?peer=local');
  await helper.fill('#name', 'Rohan');
  await helper.click('#start');
  check(await waitFor(helper, () => window.__ph && window.__ph.link, 10000), 'helper gets an invite link');
  const joinUrl = await helper.evaluate(() => window.__ph.link);
  console.log('     link:', joinUrl);

  const phone = await ctx.newPage();
  watch(phone, 'phone');
  await phone.setViewportSize({ width: 390, height: 844 });
  await phone.goto(joinUrl);
  check((await phone.textContent('#intro-title')) === 'Rohan wants to see what you see.', 'phone shows who is asking');
  await phone.screenshot({ path: `${shots}/phone-intro.png` });
  await phone.click('#start');
  check(await waitFor(helper, () => document.getElementById('video').videoWidth > 0 && !document.getElementById('call').hidden, 15000), 'relative joins: helper sees their camera');
  check(await waitFor(phone, () => document.getElementById('who').textContent === 'Connected to Rohan', 5000), 'phone says Connected to Rohan');
  check(await waitFor(phone, () => window.__ph.workerReady && window.__ph.pump, 30000), 'phone tracker loads');
  const vsize = await phone.evaluate(() => [document.getElementById('video').videoWidth, document.getElementById('video').videoHeight]);
  console.log('     phone camera:', vsize.join('x'));

  // Record every tracking result with the true frame number.
  await phone.evaluate(`(() => { const decode = ${DECODE}; window.__e2e = [];
    __ph.pump.onResult((m) => { const img = __ph.pump.frame(m.id); if (img) __e2e.push({ id: m.id, state: m.state, step: m.step, x: m.x, y: m.y, idx: decode(img), t: performance.now() }); }); })()`);

  await helperClickAtTruth(helper, shake.truth);
  check(await waitFor(helper, () => window.__ph.steps.active === 1, 5000), 'helper places pin: phone locks on and step 1 is showing');
  await helper.waitForTimeout(4000);
  const rows = await phone.evaluate(() => __e2e.filter((r) => r.step === 1));
  const D = (2 * shake.truth.button.r * 0.62) / 480; // one button diameter, normalized to width
  let good = 0, wild = 0, locked = 0;
  for (const r of rows) {
    if (r.state !== 'locked') continue;
    locked++;
    const t = shake.truth.truth[r.idx % shake.truth.truth.length];
    const e = Math.hypot(r.x - t.x, (r.y - t.y) * (270 / 480));
    if (e <= D) good++;
    if (e > 2 * D) wild++;
  }
  const fps = await phone.evaluate(() => __ph.pump.fps);
  console.log(`     ${rows.length} frames tracked (${fps.toFixed(1)} fps), ${locked} locked, ${good} within one button, ${wild} over two`);
  check(rows.length > 30 && locked / rows.length >= 0.8, 'arrow stays locked (>= 80% of frames)');
  check(locked > 0 && good / locked >= 0.9 && wild / locked <= 0.01, 'arrow locks near truth (>= 90% within one button, <= 1% over two)');
  check(await waitFor(helper, () => window.__ph.track && window.__ph.track.state === 'locked', 3000), 'helper sees where the phone draws the arrow');
  await phone.screenshot({ path: `${shots}/phone-live.png` });
  await helper.screenshot({ path: `${shots}/helper-live.png` });

  // A second step, then undo it.
  await helperClickAtTruth(helper, shake.truth);
  check(await waitFor(helper, () => window.__ph.steps.active === 2, 5000), 'second step locks on');
  await helper.click('#undo');
  check(await waitFor(phone, () => window.__ph.steps.count === 1 && window.__ph.steps.active === 1, 3000), 'undo removes step 2 on the phone and step 1 shows again');

  // Save.
  await helper.click('#save');
  await helper.fill('#title', 'Switch the TV to Roku');
  await helper.click('#save-dialog button[value="ok"]');
  check(await waitFor(helper, () => document.getElementById('saved-note').textContent === 'Saved on their phone: Switch the TV to Roku', 5000), 'save works: helper sees it saved on the phone');
  const saved = await phone.evaluate(async () => (await import('/src/store/guides.js')).listGuides());
  check(saved.length === 1 && saved[0].title === 'Switch the TV to Roku' && saved[0].steps === 1, 'phone stored the guide with 1 step');

  // End from the helper: the phone shows the saved screen.
  await helper.click('#end');
  check(await waitFor(phone, () => !document.getElementById('saved').hidden, 5000), 'phone shows Saved after the call');
  check((await phone.textContent('#saved-title')) === 'Saved: Switch the TV to Roku', 'saved screen names the guide');
  await phone.screenshot({ path: `${shots}/phone-saved.png` });

  // ---------- auto-save when the helper just leaves ----------
  await helper.goto(BASE + 'help.html?peer=local');
  await helper.click('#start');
  await waitFor(helper, () => window.__ph && window.__ph.link, 10000);
  const link2 = await helper.evaluate(() => window.__ph.link);
  await phone.goto(link2);
  await phone.click('#start');
  await waitFor(helper, () => document.getElementById('video').videoWidth > 0, 15000);
  await waitFor(phone, () => window.__ph.workerReady && window.__ph.pump, 30000);
  await helper.waitForTimeout(800);
  await helperClickAtTruth(helper, shake.truth);
  await waitFor(helper, () => window.__ph.steps.active === 1, 5000);
  await helper.close(); // closing the laptop tab, no Save
  check(await waitFor(phone, () => !document.getElementById('saved').hidden, 15000), 'auto-saves on disconnect');
  const titles = await phone.evaluate(async () => (await import('/src/store/guides.js')).listGuides().then((g) => g.map((x) => x.title)));
  check(titles.some((t) => /^Help from Rohan, [A-Z][a-z]{2} \d{1,2}$/.test(t)), `auto-saved title "Help from Rohan, <date>" (${titles.join(' | ')})`);

  // ---------- camera refused ----------
  const denied = await ctx.newPage();
  watch(denied, 'denied');
  await denied.setViewportSize({ width: 390, height: 844 });
  await denied.addInitScript(() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('denied', 'NotAllowedError'); }; });
  await denied.goto(link2);
  await denied.click('#start');
  check(await waitFor(denied, () => !document.getElementById('denied').hidden, 3000)
    && (await denied.textContent('#denied-msg')) === "PointHere can't use the camera. Open Settings → Safari → Camera, choose Allow, then come back and tap Try again.",
  'denied camera shows help');
  await denied.screenshot({ path: `${shots}/phone-denied.png` });
  await denied.close();

  await ctx.close();
} catch (e) {
  console.log('FAIL e2e crashed:', e.stack || e);
  failed++;
} finally {
  const real = errors.filter((e) => !/Could not connect to peer|peer-unavailable|Lost connection to server/i.test(e));
  check(real.length === 0, 'no console errors' + (real.length ? ':\n  ' + real.slice(0, 8).join('\n  ') : ''));
  server.close();
  peerServer.close?.();
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll e2e checks passed');
  process.exit(failed ? 1 : 0);
}
