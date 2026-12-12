# PointHere Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A website where a helper on a laptop places arrows that stick to the real buttons seen through a relative's phone camera, and the relative can replay those arrows later without a call.

**Architecture:** Static ES-module site, with no bundler. Two browsers talk peer to peer through WebRTC, with PeerJS's free cloud server doing the matchmaking. All computer vision runs on the relative's phone inside a classic Web Worker using OpenCV.js. The vision core is a plain module that takes `cv` as an argument, so the same code runs in Node for tests. Saved guides live in the relative's IndexedDB, and a service worker caches the app so replays work offline.

**Tech Stack:** HTML/CSS/vanilla JS (ES modules), PeerJS 1.5.5, @techstark/opencv-js 5.0.0-release.1, qrcode-generator 2.0.4, `peer` 1.0.2 (local matchmaking server for tests only), Node 20 `node:test`, and playwright-core with the cached Chromium (same setup as `C:\Users\Kolli\Projects\mimic\tools\e2e.mjs`).

**Spec:** `docs/superpowers/specs/2026-12-11-pointhere-design.md`

## Global Constraints

- Deadline Tue Dec 15, 2026, 11:45pm EST. A live call with sticky arrows must work on Rohan's iPhone by **Sat Dec 12 afternoon**, for user testing.
- Relative side: text 20 px or larger, buttons 56 px or larger, high contrast, one action per screen, portrait.
- No technical words on the relative side. Example copy: "Let PointHere use your camera so Rohan can see what you see". Never write "permissions" or "WebRTC".
- Never guess: if tracking isn't confident for more than **0.5 s**, hide the arrow and show "Point at the [object] again".
- Lock-on: if a pin can't be found within **1 s**, the helper sees "Couldn't lock on. Ask them to hold still, then tap again."
- Accuracy target: the arrow is within one button's width in **at least 90% of frames** during normal hand-held motion.
- Voice clip per step: from when the arrow is placed until the next arrow, **10 s at most**.
- Reference photo: about **640 px** wide, JPEG.
- Re-match against the reference **every ~15 frames**, or sooner when the fast path looks wrong.
- No secrets in the repo. A relay (TURN) key, if one is needed, is pasted on the helper's laptop and travels only in the invite link after `#`.
- No video or guides on any server. No accounts. No AI services.
- No mascots, emoji or jokes in the interface.
- Commits stay local. Pushing to GitHub and turning on Pages is public, so it waits for Rohan's OK.

## Review Focus

1. **The phone rotates or the video size changes mid-call.** Arrows must still land on the button. Every mapping uses the current `videoWidth`/`videoHeight`. Tested in Task 2 (`maps after rotation`) and Task 8.
2. **The helper taps blank, featureless plastic.** The relative's phone must report `failed`, not place an arrow somewhere plausible. Tested in Task 4 (`refuses textureless patch`).
3. **During a replay, the relative points at a different but similar remote.** No arrow appears. Tested in Task 4 (`rejects different remote`).
4. **The helper's tab closes or the call drops before Save.** The relative keeps the steps so far as a guide titled "Help from <name>, <date>". Tested in Task 11 (`auto-saves on disconnect`).
5. **Camera or microphone access is refused on the iPhone.** The relative sees plain instructions for turning it back on in Settings → Safari → Camera, not a blank screen. Tested in Task 8 (`denied camera shows help`).

---

## File Structure

```
pointhere/
  index.html          home: "Help someone" + "Your saved guides"
  help.html           helper (laptop)
  join.html           relative, live call (phone)
  guide.html          relative, replay a saved guide (phone)
  sw.js               offline cache        manifest.webmanifest
  css/app.css         shared styles (relative rules from Global Constraints)
  src/geom.js         homography + video/screen coordinate mapping (pure)
  src/log.js          timestamped event log + JSON export
  src/net/protocol.js message shapes + validation (pure)
  src/net/link.js     build/parse invite links (pure)
  src/net/session.js  PeerJS wrapper: hostSession / joinSession
  src/vision/core.js  preprocess, locatePatch, StepTracker, Recognizer, edgeOutline (takes cv)
  src/vision/worker.js classic worker: loads vendor/opencv.js, wraps core.js
  src/vision/pump.js  FramePump: video -> 480px RGBA -> worker, one frame in flight
  src/audio/clips.js  ClipRecorder: per-step voice clips from the helper's incoming audio
  src/store/guides.js IndexedDB: saveGuide / listGuides / getGuide / deleteGuide
  src/ui/arrow.js     draws the ring + numbered arrow on an overlay canvas
  src/ui/helper.js  src/ui/relative.js  src/ui/replay.js  src/ui/home.js
  vendor/             peerjs.min.js, opencv.js, qrcode.js (copied by tools/vendor.mjs)
  tools/serve.mjs     static server (port 4420)     tools/vendor.mjs
  tools/make-y4m.mjs  synthetic fake-camera video for Chrome
  tools/e2e.mjs       headless Chrome end-to-end
  test/fixtures/scene.mjs  synthetic remotes + known motion (uses cv)
  test/*.test.mjs     test/run-all.mjs
```

**Shared coordinate rule:** the vision code works in **processing pixels**: frames scaled so the width is 480 (height by aspect). Everything sent between devices uses **normalized** coordinates (0–1 of the video frame). `geom.js` converts between them.

---

### Task 1: Repo, dependencies, and an OpenCV smoke test

**Files:** create `package.json`, `.gitignore` (node_modules, `*.y4m`, `shots/`), `tools/serve.mjs` (copy Mimic's, add `.webmanifest`, `.wasm`, `.jpg` and `.mp4` types, default port 4420), `tools/vendor.mjs`, `test/run-all.mjs` (runs every `test/*.test.mjs`), `test/opencv.test.mjs`, `README.md` (one paragraph for now).

**Interfaces:** Produces `loadCv(): Promise<cv>` in `test/fixtures/cv.mjs`, which loads `@techstark/opencv-js` in Node and resolves once the runtime is ready.

- [ ] **Step 1:** `npm init -y`, set `"type": "module"` and the scripts `"test": "node test/run-all.mjs"` and `"e2e": "node tools/e2e.mjs shots"`. Run `npm i -D @techstark/opencv-js@5.0.0-release.1 peerjs@1.5.5 qrcode-generator@2.0.4 peer@1.0.2`.
- [ ] **Step 2:** Write `test/opencv.test.mjs`. Assert that `cv.ORB`, `cv.BFMatcher`, `cv.calcOpticalFlowPyrLK`, `cv.findHomography`, `cv.CLAHE`, `cv.matchTemplate`, `cv.Canny` and `cv.warpPerspective` are functions. Assert that `cv.putText` exists, or note its absence for Task 3.
- [ ] **Step 3:** Run `npm test` and expect PASS. If a function is missing from this build, stop and record which one; Task 4 must then work around it.
- [ ] **Step 4:** Write `tools/vendor.mjs`. It copies `node_modules/peerjs/dist/peerjs.min.js`, `node_modules/@techstark/opencv-js/dist/opencv.js` and `node_modules/qrcode-generator/qrcode.js` into `vendor/`. Run it and check that all three files exist.
- [ ] **Step 5:** Commit: `chore: scaffold PointHere with OpenCV smoke test`.

### Task 2: Geometry (pure)

**Files:** create `src/geom.js` and `test/geom.test.mjs`.

**Interfaces, produced:**
- `applyH(H: number[9], p: {x,y}) -> {x,y}`: row-major 3×3.
- `fitRect(videoW, videoH, boxW, boxH, mode: 'cover'|'contain') -> {x, y, w, h, scale}`: where the video's pixels land in the box.
- `videoToScreen(p, videoW, videoH, boxW, boxH, mode) -> {x,y}`
- `screenToVideo(p, videoW, videoH, boxW, boxH, mode) -> {x,y} | null`: `null` when the point is outside the visible video.
- `toNorm(p, w, h)` and `fromNorm(n, w, h)`.
- `arrowPose(target: {x,y}, boxW, boxH) -> {angle, tail: {x,y}}`: the arrow points at the target from the side with the most room.

- [ ] **Step 1:** Write the tests:
  - `applyH(identity)` returns the input.
  - A translation H moves (10, 20) by (+5, −3).
  - In `cover` mode, 1280×720 video in a 390×844 box gives scale 844/720 and an x offset of (390 − 1280·844/720)/2.
  - `screenToVideo(videoToScreen(p))` round-trips within 1e-9 for `cover` and `contain`.
  - **`maps after rotation`:** the same normalized point maps correctly for 1280×720 and for 720×1280 video.
  - `screenToVideo` returns `null` in the letterbox bars of `contain`.
  - `arrowPose` near the right edge gives a tail to the left of the target.
- [ ] **Step 2:** Run `node --test test/geom.test.mjs` and expect it to FAIL (module missing).
- [ ] **Step 3:** Implement the functions in `src/geom.js`.
- [ ] **Step 4:** Run the tests and expect PASS.
- [ ] **Step 5:** Commit: `feat: geometry helpers`.

### Task 3: Synthetic scenes with known motion (test fixtures)

**Files:** create `test/fixtures/scene.mjs` and `tools/make-y4m.mjs`.

**Interfaces, produced, all in processing pixels (480×270):**
- `makeRemote(cv, seed) -> { img: Mat(CV_8UC1, 200×360), buttons: [{x,y,r,label}] }`. A dark rounded body, 12+ round and rectangular buttons with light labels and a logo strip. It must be textured enough for ORB. A different `seed` gives a different layout. Draw labels with `cv.putText` if Task 1 found it; otherwise use simple bar and dot glyphs.
- `makeFrame(cv, remote, H: number[9], opts: {glare?: boolean, blur?: number, noise?: number, bg?: number}) -> Mat(480×270)`: warps the remote onto a mildly textured "table" background with the given H.
- `motionPath(kind: 'shake'|'tilt'|'approach'|'sweep', n: number) -> number[9][]`: per-frame homographies.
  - `shake`: ±6 px jitter plus ±2° rotation.
  - `tilt`: up to 25° of perspective.
  - `approach`: scale 0.8 → 1.5.
  - `sweep`: the remote leaves the frame for 15 frames, then returns.
- `truth(H, button) -> {x,y}`: the button's true position in the frame.
- `tools/make-y4m.mjs <out.y4m> <kind> <seconds>`: writes 640×360 30 fps I420 frames of the same scene. It also writes `<out>.truth.json` with the true position of button 0 per frame, in normalized coordinates. This is the fake camera for Chrome (`--use-file-for-fake-video-capture`).

- [ ] **Step 1:** Write `test/scene.test.mjs`:
  - `makeRemote(cv, 1)` gives a 200×360 image with at least 300 ORB keypoints.
  - `makeRemote(cv, 2)` gives a different image (mean absolute difference over 10).
  - The identity frame puts button 0 where `truth` says: the patch around the truth point correlates over 0.9 with the remote's own patch.
- [ ] **Step 2:** Run it and expect FAIL. Implement. Run it and expect PASS.
- [ ] **Step 3:** Run `node tools/make-y4m.mjs shots/shake.y4m shake 6`. The file size must be 640·360·1.5·180 bytes plus headers. Check that the truth JSON has 180 entries.
- [ ] **Step 4:** Commit: `test: synthetic remotes with known motion`.

### Task 4: Vision core (built by Gemini, checked by Claude)

> **Executor note:** Claude writes this task's test file first. Gemini then builds `src/vision/core.js` in its own worktree (ask-gemini builder mode, sandbox on, `node_modules` present) until `node --test test/core.test.mjs` passes. Claude reads the diff, reruns the tests outside the sandbox, and merges.

**Files:** create `src/vision/core.js` and `test/core.test.mjs`.

**Interfaces, produced (every Mat that is created is deleted; no leaks across 1,000 calls):**
- `preprocess(cv, gray: Mat) -> Mat`: Gaussian blur σ≈1.2, then CLAHE (clip 2.0, 8×8 tiles). The caller deletes the result.
- `glareMask(cv, gray: Mat) -> Mat`: 0 where the pixel is over 245 (dilated 3 px), 255 elsewhere.
- `locatePatch(cv, frame: Mat, patch: Mat, hint: {x,y}, radius: number) -> {x, y, score} | null`: `matchTemplate` TM_CCOEFF_NORMED inside a window around `hint`. It retries once with 2× the radius. It returns `null` if the best score is under 0.6 **or** the patch's own texture (standard deviation under 8) is too flat to lock onto.
- `class StepTracker`:
  - `constructor(cv, opts = {reanchorEvery: 15, lostAfterMs: 500, region: 0.45})`
  - `start(frame: Mat, anchor: {x,y}, tMs) -> boolean`: saves the reference (a clone of the frame) and seeds features inside a box whose side is `region` × the frame width around the anchor. It returns false when there are fewer than 25 good features.
  - `update(frame: Mat, tMs) -> {state: 'locked'|'searching'|'lost', x, y, confidence}`. Every frame, it runs pyramidal LK on the seeded points and fits a homography from the reference to the current frame (RANSAC, 4 px). Every `reanchorEvery` frames, or when the LK inlier share drops under 0.5, it runs ORB with a ratio-0.75 match against the reference and RANSAC, and re-seeds. `searching` means not confident for under `lostAfterMs`; `lost` means longer. It returns no x, y unless the state is `locked`.
  - `reference() -> Mat` (do not delete) and `dispose()`.
- `class Recognizer`:
  - `constructor(cv, refGray: Mat, anchor: {x,y})`
  - `match(frame: Mat) -> {ok, point?, H?, inliers, ratio}`. ORB with 1,000 features and a ratio test. It is ok only if inliers ≥ 20, ratio ≥ 0.35 and H is sane: the determinant of its top-left 2×2 is in [0.2, 5], and the four warped corners of the reference form a convex quad.
  - `dispose()`
- `edgeOutline(cv, refGray: Mat) -> {w, h, data: Uint8Array}`: Canny (60, 150) on the blurred reference, dilated once.

- [ ] **Step 1:** Write `test/core.test.mjs` using the Task 3 fixtures:
  - `locates after motion`: a 40×40 patch cut around button 0 at frame 0 is found at frame 12 of `shake` within 3 px of truth.
  - `refuses textureless patch`: a patch from flat body plastic returns `null`.
  - `tracks shake`, `tracks tilt`, `tracks approach`: over 120 frames each, `locked` frames within one button diameter of truth are ≥ 90% of all frames. `locked` frames more than 2 diameters off are ≤ 1%.
  - `hides when gone`: on `sweep`, the state is not `locked` while the remote is out of frame. The state is `lost` by 0.5 s after it leaves (at 30 fps). It is `locked` again within 1 s of its return.
  - `recognizes later`: a Recognizer built from the identity frame matches ≥ 9 of 10 frames drawn from `tilt`, `approach`, `glare: true` and `blur: 1.5`, with the point within one diameter.
  - `rejects different remote`: 0 of 10 frames of `makeRemote(cv, 2)` match.
  - `no leaks`: after 1,000 `update` calls, the count of live Mats has grown by less than 5 (count through a wrapper, or check `cv.Mat` allocation if the build exposes it; otherwise track every Mat created in a set).
- [ ] **Step 2:** Run it and expect FAIL. Hand the task to Gemini. Claude reruns, and every test must PASS.
- [ ] **Step 3:** Commit (merge Gemini's branch): `feat: vision core (tracker, locate, recognizer)`.

### Task 5: Worker and frame pump

**Files:** create `src/vision/worker.js` and `src/vision/pump.js`. These are checked in Task 11's e2e, because a worker can't run under `node:test`.

**Interfaces:**
- Consumes all of Task 4.
- Worker messages, in (`postMessage`):
  - `{type:'init', cvUrl}` → out `{type:'ready'}`
  - `{type:'frame', id, w, h, rgba: ArrayBuffer (transferred), t}` → out `{type:'track', id, step, state, x, y}` with x, y normalized, or `{type:'recog', id, ok, x, y}` in replay mode. Every frame is answered, so the pump can send the next one.
  - `{type:'pin', step, x, y, patch: {w, h, data: Uint8Array}}` with x, y normalized and the patch in processing pixels. This locates the patch in the newest frame and starts a StepTracker. Out `{type:'pinned', step, ok, frameId}` (`frameId` = the frame used as the reference) or `{type:'pinned', step, ok: false}` after 1 s of failure.
  - `{type:'activate', step}`: re-`start`s the tracker for that step from its stored reference and anchor (Recognizer-assisted).
  - `{type:'replay', ref: {w, h, data}, anchor}`: switches to Recognizer mode. Once it matches, it hands over to a StepTracker so motion stays smooth.
  - `{type:'outline', ref}` → out `{type:'outline', w, h, data}`.
- `class FramePump(video: HTMLVideoElement, worker: Worker, {width: 480})`
  - `start()` / `stop()`
  - Keeps a ring of the last 30 frames' ImageData (keyed by id), so the main thread can JPEG the reference frame.
  - `frame(id) -> ImageData | undefined`
  - `onResult(cb)`
  - Never more than one frame in flight. It uses `requestVideoFrameCallback` when it exists, otherwise `requestAnimationFrame`.

- [ ] **Step 1:** Implement both files. The worker converts RGBA to gray with `cv.cvtColor`, then calls `preprocess`.
- [ ] **Step 2:** Commit: `feat: tracking worker and frame pump`.

### Task 6: Invite links, protocol and session

**Files:** create `src/net/link.js`, `src/net/protocol.js`, `src/net/session.js`, `test/net.test.mjs`.

**Interfaces, produced:**
- `makeJoinLink(baseUrl, {id, name, turn?}) -> string`: `join.html#id=…&n=…[&t=<base64url JSON of iceServers>]`.
- `parseJoinLink(hash) -> {id, name, turn?} | null`
- `newSessionId() -> 'ph-' + 10 random [a-z0-9]`
- `protocol.js` message kinds, each with a constructor and `isValid(msg)`:
  - helper → relative: `pin{step, x, y, patch}`, `undo{step}`, `activate{step}`, `save{title}`, `end{}`
  - relative → helper: `hello{device}`, `track{step, state, x, y}` (≤ 10 Hz), `pinned{step, ok}`, `saved{title, steps}`
- `session.js`:
  - `hostSession({id, name, iceServers, peerOpts}) -> {on(evt, cb), send(msg), answer(micStream), close()}` with events `open`, `connected`, `call(remoteStream)`, `message(msg)`, `closed`.
  - `joinSession({id, iceServers, peerOpts, stream}) -> same shape`.
  - `peerOpts` defaults to PeerJS cloud. Tests pass `{host: '127.0.0.1', port: 9000, path: '/ph'}` (the local `peer` server).
  - Default iceServers are `[{urls: 'stun:stun.l.google.com:19302'}]` plus the `turn` entries from the link.

- [ ] **Step 1:** Write the tests:
  - The link round-trips the name "Rohan K" and a turn array.
  - `parseJoinLink('#garbage')` returns `null`.
  - The id matches `/^ph-[a-z0-9]{10}$/`.
  - Each protocol constructor's output passes `isValid`. A `pin` with x = 1.5 or a missing patch fails.
- [ ] **Step 2:** Run and expect FAIL. Implement. Run and expect PASS.
- [ ] **Step 3:** Commit: `feat: invite links, protocol, PeerJS session`.

### Task 7: Helper page

**Files:** create `help.html`, `src/ui/helper.js`, `css/app.css` (shared), `src/log.js`.

**Interfaces:**
- Consumes `geom.screenToVideo` (`contain` mode), `session.hostSession`, `protocol`, `makeJoinLink`, and `vendor/qrcode.js`.
- `log.js`: `log(type, data)`, `entries()`, `exportJson() -> Blob`.

Behavior, per spec 5.1, 5.2, 5.4 and 5.6:
- **Setup:** a name field (remembered in localStorage), then Start. It shows the invite link, a QR code and Copy.
- **Relay key:** an optional field under "Calls on cell data (optional)". It stores the key in localStorage and, if present, mints iceServers for the link.
- **When connected:** the video is shown `contain`, with mic audio sent back through `answer`.
- **Tapping the video:**
  - maps the tap with `screenToVideo`
  - draws the current video frame to a 480-wide canvas and cuts a 40×40 gray patch around the point
  - sends `pin`, adds step N to the list as "placing…"
  - shows "Couldn't lock on. Ask them to hold still, then tap again." when `pinned{ok: false}` arrives
- **Arrow overlay:** draws the relative's latest `track` state on top of the video.
- **Steps list:** clicking a step sends `activate`. Undo sends `undo`. Save guide asks for a title, sends `save` and shows "Saved on their phone: <title>" when `saved` arrives.
- **Status:** a call timer and End.
- **Hidden log export:** triple-click the title.

- [ ] **Step 1:** Implement. Check it in Task 11's e2e (`helper places pin`).
- [ ] **Step 2:** Commit: `feat: helper page`.

### Task 8: Relative live page, arrow drawing, voice clips

**Files:** create `join.html`, `src/ui/relative.js`, `src/ui/arrow.js`, `src/audio/clips.js`.

**Interfaces:**
- Consumes `parseJoinLink`, `joinSession`, `FramePump`, the worker, `geom` (`cover` mode), and `saveGuide` from Task 9 (signature below).
- `drawArrow(ctx, {x, y, step, pulseT})`: a ring with a radius of 28 px screen pixels, a thick arrow from `arrowPose`, and the step number in a 36 px disc. High contrast: a white ring with a dark outline.
- `class ClipRecorder(remoteStream)`:
  - `start(step)`: stops any running clip first.
  - `stop() -> Promise<Blob|null>`
  - `clip(step) -> Blob|null`
  - Uses `audio/mp4` when supported (Safari), otherwise `audio/webm`. Hard stop at 10 s.

Behavior, per spec 5.1, 5.3, 5.4, 5.6 and 5.7:
- **Screen 1:** "<name> wants to see what you see." and a Start button. Start (the user gesture) calls `getUserMedia({video: {facingMode: 'environment', width: 1280, height: 720}, audio: true})`, joins the session, plays the helper's audio, and takes a Screen Wake Lock.
- **Screen 2:** full-screen video (`cover`), the overlay canvas, the top bar "Connected to <name>" with End, and "Step N of M" at the bottom.
- **Pins:** on `pin`, forward it to the worker, start the ClipRecorder for that step, and send `pinned` back.
- **Tracking:** on `track` results, draw the arrow only while `locked`. Show "Point at the [object] again" while `lost` (the object word is "remote" for now; keep it generic as "the device" if no label). Send `track` to the helper at ≤ 10 Hz.
- **Reference photos:** on `pinned{ok}`, JPEG the pump's `frame(frameId)` at 640 px wide (q 0.8) and keep it with the step's normalized anchor.
- **Saving:** on `save`, stop the clip, build `{title, helperName, createdAt, steps: [{ref: Blob, refW, refH, anchor: {x,y}, clip: Blob|null}]}`, call `saveGuide`, reply `saved`, and show "Saved: <title>" with a Done button.
- **Disconnect:** on `end` or disconnect with at least 1 step, auto-save with the title "Help from <name>, <Mon D>".
- **Logging:** log every event listed in spec 5.8 through `log.js`. Triple-tap "Connected to …" to export the log.
- **Camera refused (`denied camera shows help`):** if `getUserMedia` throws `NotAllowedError`, show "PointHere can't use the camera. Open Settings → Safari → Camera, choose Allow, then come back and tap Try again."

- [ ] **Step 1:** Implement. Check it in Task 11's e2e (`arrow locks near truth`, `denied camera shows help`).
- [ ] **Step 2:** Commit: `feat: relative live page with sticky arrows and voice clips`.

### Task 9: Saved guides, home and replay

**Files:** create `src/store/guides.js`, `index.html`, `src/ui/home.js`, `guide.html`, `src/ui/replay.js`.

**Interfaces, produced:**
- `saveGuide(guide) -> Promise<id: string>`, `listGuides() -> Promise<{id, title, createdAt, thumb: Blob}[]>`, `getGuide(id) -> Promise<guide|null>`, `deleteGuide(id) -> Promise<void>`. Database `pointhere`, version 1, store `guides`, keyPath `id`.

Behavior, per spec 5.5:
- **Home:** a "Help someone" button (to `help.html`) and big tiles of saved guides (step-1 photo and title), opening `guide.html#id=…`. Long-press or a small "Remove" on each tile deletes it, with a confirm.
- **Replay:**
  - Start (the gesture), then the camera.
  - The ghost outline of the current step's reference is drawn at 30% opacity with `cover` mapping. The worker runs in `replay` mode.
  - On the first `recog{ok}`: the arrow appears, the clip plays once, and the buttons are "Done, next step", "Hear it again" and "Show me the photo". The photo shows the reference JPEG with `drawArrow` at the anchor.
  - The last step shows "All done" and Home.

- [ ] **Step 1:** Implement. Check it in Task 11's e2e (`replay recognizes`, `offline replay`).
- [ ] **Step 2:** Commit: `feat: saved guides and replay`.

### Task 10: Offline cache

**Files:** create `sw.js` and `manifest.webmanifest`. Modify the four HTML pages to register the service worker and link the manifest.

- [ ] **Step 1:** Write `sw.js`. On install, it caches every page, `css/`, `src/`, and `vendor/` (including `opencv.js`). Pages use network-first with a cache fallback; `vendor/` and `src/` use cache-first. The cache is versioned `ph-v1`, and old caches are deleted on activate.
- [ ] **Step 2:** Commit: `feat: offline cache`.

### Task 11: End-to-end in headless Chrome

**Files:** create `tools/e2e.mjs`.

Setup:
- Start `tools/serve.mjs` on port 4420, plus a `peer` PeerServer on 9000 at path `/ph`.
- Pages get `?peer=local` so `session.js` uses it.
- Launch the cached Chromium the way Mimic's e2e does, with `--use-fake-ui-for-media-stream --use-fake-device-for-media-stream --use-file-for-fake-video-capture=shots/shake.y4m`.
- The helper and the relative run in two contexts.

Checks (print PASS/FAIL each; exit 1 on any FAIL):
1. **`relative joins`:** the helper gets `connected` within 10 s, and the relative shows "Connected to Tester".
2. **`helper places pin`:** a click at button 0's truth point (frame-synchronized through `__ph.lastFrameId`) leads to `pinned{ok: true}` within 1 s.
3. **`arrow locks near truth`:** over the next 4 s, `locked` reports are within one button diameter of the truth JSON for at least 90% of frames.
4. **`helper sees arrow`:** the helper received at least 20 `track` messages.
5. **`save works`:** Save with the title "TV input" leads to `saved`, and `listGuides()` in the relative context has 1 guide with 1 step and a ref Blob over 5 KB.
6. **`auto-saves on disconnect`:** a new session gets 1 pin, then the helper page closes. A guide titled "Help from Tester, <date>" appears.
7. **`replay recognizes`:** open `guide.html#id=<id>` in the relative context with the y4m switched to `tilt` (a new context with that flag). `recog{ok}` arrives within 3 s, with the point within one diameter of the truth.
8. **`offline replay`:** `context.setOffline(true)`, reload the guide page, and check 7 again.
9. **`denied camera shows help`:** in a context without the fake-ui flag and with camera permission denied, `join.html` shows the Settings → Safari → Camera text.
10. **Screenshots:** relative at 390×844 and helper at 1280×800, in `shots/`.
11. **Errors:** no page errors or console errors in any context.

- [ ] **Step 1:** Write `tools/e2e.mjs`. Run `npm run e2e` and fix until all checks PASS.
- [ ] **Step 2:** Commit: `test: end-to-end flows in headless Chrome`.

### Task 12: Review, README, and handoff to the phone

- [ ] **Step 1:** Gemini does a blind review (ask-gemini, plan mode, reading the whole repo): at most 8 real bugs with file, line and an example. Claude verifies each claim and fixes the real ones with a regression test where possible. Then rerun `npm test` and `npm run e2e`.
- [ ] **Step 2:** Write the README:
  - what it is
  - how to run it (`node tools/serve.mjs`, `npm test`, `npm run e2e`)
  - how it's built (the file table)
  - the test numbers from Tasks 4 and 11
  - credits: OpenCV.js, PeerJS, qrcode-generator, peer; Claude Code and Gemini, and what each did
- [ ] **Step 3:** Ask Rohan before going public. With his OK, create the public repo `kollirohan-blip/pointhere`, push, and turn on GitHub Pages. Then give him the phone test script:
  - laptop + iPhone on the same Wi-Fi
  - then the iPhone on cell data
  - a real TV remote: tap 3 buttons, shake, tilt, move closer
  - save, then replay with Wi-Fi off
  - record 30 s of the screen for real-footage tests
- [ ] **Step 4:** Commit: `docs: README with test results and credits`.

---

## After this plan (not code)

These follow the spec's sections 6.2 and 7 and are tracked separately:
- user testing on Sat Dec 12 and Sun Dec 13
- the fix after the first 2 testers
- tracking checks on real recordings from Rohan's phone
- the video and the Devpost write-up
