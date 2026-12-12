# PointHere

**Live tech help that points at the real button, and guides that come back.**

When a parent or grandparent gets stuck on the TV remote, the router or the thermostat, family helps over the phone: "No, the other button. The small one. Bottom left." Neither side can see what the other means, and next week they call about the same thing again.

With PointHere:

1. **Live help.** The helper opens PointHere on a laptop and texts a link. The relative taps it on their phone (no app, no account) and points the back camera at the device. The helper taps a button on the video, and a numbered arrow appears on the relative's screen, **stuck to that real button even while the phone moves.**
2. **Arrows that come back.** Every step is saved on the relative's phone: a photo of the device, where the arrow goes, and a few seconds of the helper's voice. Next time, the relative opens the guide and points the phone at the same device. The arrows reappear in order, with the helper's voice. No call needed, and it works offline.

Built for the Silicon Valley Buildathon (Dec 2026).

## Try it

- Helper (laptop, Chrome): `help.html`
- Relative (phone, Safari or Chrome): opens the link the helper sends (`join.html#…`)
- Saved guides: `index.html`

Run it locally:

```
npm install
node tools/vendor.mjs     # copies the browser libraries into vendor/ (already committed)
node tools/serve.mjs      # http://127.0.0.1:4420/help.html
npm test                  # unit and vision tests (Node)
npm run e2e               # the whole flow in headless Chrome with a fake camera
```

Phones need HTTPS for the camera, so phone testing uses the GitHub Pages copy.

## How it works

- **Video goes phone to laptop directly** (WebRTC through PeerJS). PeerJS's free cloud server only introduces the two devices. No accounts, no server storage, no AI services.
- **Tracking runs on the relative's phone**, in a Web Worker with OpenCV.js, so the arrow never waits on the network.
  - A tap sends *what* was under the finger (a 40×40 patch), not just where, because the helper's video is 0.2–0.5 s behind. The phone finds that patch in its own newest frame.
  - Every frame: optical flow (Lucas–Kanade) on feature points around the arrow, and a homography fitted from the points **nearest the tapped spot first**, so a busy background can't drag the arrow away.
  - Every 15 frames, or when the fast path looks wrong: ORB features matched against the reference frame, to remove drift.
  - Before matching: a slight blur against TV-screen moiré, local contrast (CLAHE) for faint button labels, and glare spots masked out.
  - If it isn't confident for 0.5 s, the arrow hides and the phone says "Point at the device again". It never guesses.
- **Replay** recognizes the device from the saved photo (ORB + RANSAC). A match also needs 28% of the features right around the arrow to agree, so a different remote, or the same couch behind a different remote, doesn't count.
- **Guides stay on the phone** (IndexedDB). A service worker caches the whole app, so replays work with no internet.

| File | What it does |
|---|---|
| `help.html`, `src/ui/helper.js` | Helper page: invite link and QR, live video, tap to place arrows, steps, save |
| `join.html`, `src/ui/relative.js` | Relative page: camera, arrows, voice clips, auto-save when the call ends |
| `index.html`, `src/ui/home.js` | Saved guides |
| `guide.html`, `src/ui/replay.js` | Replay a guide with no call |
| `src/vision/core.js` | Patch search, step tracker, recognizer, edge outline (takes `cv`, runs in Node and the browser) |
| `src/vision/worker.js`, `pump.js` | Tracking worker and the camera frame pump |
| `src/net/` | Invite links, message protocol, PeerJS session, relay settings |
| `src/store/guides.js`, `src/audio/clips.js` | Saved guides, per-step voice clips |
| `sw.js` | Offline cache |
| `test/`, `tools/e2e.mjs` | Tests, synthetic remotes with known motion, end-to-end run |

## Testing

The tracker is measured against synthetic remotes drawn with OpenCV and moved along known paths (shake, 3D tilt, moving closer, leaving the frame), so every frame has an exact right answer.

RESULTS_PLACEHOLDER

## Credits

- [OpenCV.js](https://opencv.org/) (via `@techstark/opencv-js`), Apache 2.0: all the computer vision.
- [PeerJS](https://peerjs.com/), MIT: the peer-to-peer call and its free matchmaking server; `peer` (PeerJS server) for local tests.
- [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator), MIT: the invite QR code.
- Google's public STUN server, for finding a direct path between the devices.
- **Built by Rohan Kolli with AI tools:** Claude Code (Anthropic) wrote most of the app, the tests and the synthetic test scenes. Gemini (Google, through the Antigravity CLI) wrote the first version of the vision core (`src/vision/core.js`) from Claude's tests, and did a blind code review. Claude's review then found that a busy background could pull the arrow off the button, and rewrote the fitting to follow the tapped object.
