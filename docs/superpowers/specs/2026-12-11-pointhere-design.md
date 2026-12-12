---
type: design
project: PointHere (working name)
date: 2026-12-11
status: draft, waiting on Rohan's approval
for: Silicon Valley Buildathon on Devpost, deadline Tue Dec 15, 2026, 11:45pm EST (written Fri Dec 11)
research: [[raw/projects/sv-buildathon/index]]
---

# PointHere: design

**One line:** live tech help for a relative, where your arrows stick to their real buttons, and come back later without a call.

## 1. The problem, and what it does

When a parent or grandparent gets stuck on a physical device (the TV remote, the router, the thermostat, the microwave), family helps over the phone: "No, the other button. The small one. Bottom left." Neither side can see what the other means. Next week they call again about the same thing.

PointHere does two things:

1. **Live help.** The helper opens PointHere on a laptop and texts a link. The relative taps it on their phone, with no install and no account, and points the back camera at the device. They talk through the phone's speaker. The helper sees the camera feed and taps a button on it. A numbered arrow appears on the relative's screen, locked onto that real button even while the phone moves.
2. **Arrows that come back.** Each step is saved on the relative's phone: a photo of the device, where the arrow goes, and a few seconds of the helper's voice from that moment. Next time, the relative opens the saved guide and points the phone at the same device. The arrows reappear in order, with the helper's voice, and no call is needed.

**Who it's for:** mainly the person being helped (often older, or not confident with tech). Also the family member who usually ends up as tech support.

**Why:** to win 1st place in the Silicon Valley Buildathon. The judges score four things (no weights given), and this design aims at each one:

| Criterion (as worded on Devpost) | How PointHere answers it |
|---|---|
| Execution: does the demo show a working core feature? | A real call, a real remote, and an arrow that stays on the button while the phone shakes. Then a replay with no call. |
| Originality: what makes the approach distinctive? | Nothing like it on Devpost. The nearest winner ("Show ME") is an AI guide, and the products that work like this are paid business tools that need an app. Saving a call as a guide that reappears on the real object is new. |
| Value to users: how well does it serve the people it was built for? | Measured against an ordinary phone call, with real relatives doing real tasks on their own devices. |
| Demo and iteration: does the team show how testing shaped the build? | Numbers from the user test, plus a clear "what changed after the first two testers" story. |

## 2. Goals, non-goals, anti-goals

**Goals**
- Someone who has never seen PointHere joins from a texted link in under 30 seconds and sees arrows on their real device.
- Arrows stay on the right button during normal hand-held use: shaking, small tilts, moving closer.
- Saved guides replay with no call and no internet.
- A real test with real people before Dec 15, with numbers, and a change made because of it.
- A complete submission: live link, public repo, 2–3 minute video, Devpost write-up.

**Non-goals for this version**
- A native iPhone or Android app.
- Accounts or logins.
- Storing video or guides on a server.
- AI or vision models from outside companies.
- Helping with things on the relative's own phone screen (apps, settings). The camera points at other devices.
- Group calls, or more than one helper.
- Sending a saved guide to another phone. This is a stretch goal; see section 8.

**Anti-goals: it fails if any of these happen, even if it works**
- It feels like spyware or remote control. The relative always sees what is happening, can end the call at any time, and nothing is recorded on a server.
- The relative has to sign up, install something, or type anything beyond tapping the link and allowing the camera and microphone.
- An arrow points confidently at the wrong button. When tracking isn't sure, hide the arrow and say "Point at the remote again" rather than guess.
- The interface looks gimmicky. It should be plain and clean, with no jokes, mascots or emoji in the interface.

## 3. Constraints

- **Built on Rohan's Windows PC as a website**, hosted free on GitHub Pages. iPhones only allow the camera on https pages, and GitHub Pages is https.
- **Main devices:** the relative uses an iPhone (Safari), and Rohan's iPhone is the test phone. The helper uses Chrome on a Windows laptop. It should also work in Chrome on Android, but that isn't the focus.
- **Deadline:** Tue Dec 15, 11:45pm EST. Judging Dec 16–20. Rohan has school on weekdays, so most real-person testing happens Sat Dec 12 and Sun Dec 13. A working live call is needed by Saturday afternoon. A second round of testing after fixes can run Monday evening.
- **No paid services.** An account only if it can't be avoided (likely only a free relay for calls on cell data), and Rohan creates it himself.
- **Credits:** reused tools must be credited (for example OpenCV.js and PeerJS), and so must the AI help (Claude Code and Gemini), saying who did what. Rohan enters solo.
- **Privacy:** video goes straight from device to device. Guides stay on the relative's phone.
- **No secrets in the public repo (Claude's call).** If calls on cell data need a relay (TURN), its key is never in the code. The helper pastes it once on their own laptop, where it's kept in that browser. The helper page then gets short-lived relay credentials and puts them in the invite link after the `#`, which browsers never send to servers. If no relay is set up, calls on Wi-Fi only are acceptable for the test, since testers will be at home.

## 4. Approaches considered

1. **Everything in the browser, phone to laptop directly (chosen).** The video goes straight between the two devices (WebRTC). A free public matchmaking server (PeerJS) introduces them, with no account. Google's public servers help them find each other, and a free relay is added only if cell data needs it. Arrows are tracked on the relative's phone with classic computer vision. Guides stay on the phone.
   - Pros: free, private, nothing to sign up for, replays work offline.
   - Con: some cell networks block direct connections (to be checked on day one).
2. **A hosted video service** (LiveKit, Daily). Calls connect on any network. But it needs an account and key, a small server to hand out tokens, and family video passes through a company's servers.
3. **An AI vision model finds the buttons** for replays. It handles glare and odd angles better. But each lookup takes 1–2 seconds, it needs a key, it sends photos of people's homes to an AI company, and it moves toward "Show ME", the existing winner, so it is less original.

Rohan left the how to Claude, and Claude chose 1.

## 5. How it works

### 5.1 The pieces
- **Helper page (laptop, Chrome).**
  - Type your name, then start a session. Get a link, a QR code and a copy button.
  - See the live camera; tap to place arrows; see a step list with Undo; save the guide; end the call.
- **Relative page (phone, Safari).**
  - Open the link and see one plain screen: "Rohan wants to see what you see. Tap Start, then allow the camera and microphone."
  - Then the camera fills the screen and the arrows appear on it.
  - After the call: "Saved: Switch the TV to Roku."
  - A home screen lists saved guides.
- **Connection.** Video goes from the relative's back camera to the helper, and audio goes both ways. A data channel carries arrows and events. The relative's phone sends back where it is drawing each arrow, so the helper sees exactly what the relative sees.
- **Tracking runs on the relative's phone**, so the arrows don't lag behind the network.
- **One step at a time (Claude's call).** During a call, only the active step's arrow is tracked and shown. That is the newest arrow the helper placed. Placing a new arrow makes the previous step done. The helper can click an earlier step in the list to make it active again. One thing at a time is easier for the relative, and it means the iPhone tracks one object at a time. It also avoids false "Point at the remote again" messages when the next step is on the TV.
- **The relative's screen stays awake during a call.** Use the Screen Wake Lock API, which Safari supports from iOS 16.4.

### 5.2 Placing an arrow despite the delay
The helper's video arrives about 0.2–0.5 seconds late, so a tap sends **what** was under the finger as well as where:
1. The helper page grabs the frame on screen and cuts out a small patch around the tap, roughly 96×96 pixels at the video's own resolution.
2. It sends that patch with the tap position.
3. The relative's phone searches for the patch near that spot in its current frame, widening the search if needed, and starts tracking from where it matches.

If there is no confident match within about 1 second, the helper sees "Couldn't lock on. Ask them to hold still, then tap again."

### 5.3 Keeping the arrow on the button
The front of a device is treated as roughly flat. When an arrow is placed, the phone saves a reference frame of the object.
- **Every frame:** follow feature points near the arrow (optical flow) to update how the object has moved (a homography), and draw the arrow through it.
- **Every ~15 frames, or when the fast path looks wrong:** match keypoints against the reference frame (ORB features with RANSAC) to remove drift.
- **When confidence is low for more than about 0.5 seconds:** hide the arrow and show "Point at the [object] again". Never guess.
- **Before matching:** prepare each frame for glossy black plastic and TV screens. Blur slightly to kill screen moiré, boost contrast locally (CLAHE) so faint button labels show, and ignore blown-out glare spots.
- **Library:** OpenCV.js has all of this. The builder may switch to something lighter if load time or speed on the iPhone is bad. Cache it after the first load.
- **Accuracy target:** the arrow stays within one button's width (about 1 cm on a remote held at arm's length) in at least 90% of frames during normal hand-held use. This is measured on recordings (section 6.1), not assumed.

### 5.4 Steps and saved guides
- **Steps:** every arrow is a numbered step (1, 2, 3). Steps can be on different objects, for example the remote and then the TV, and each step keeps its own reference frame. The helper can undo the last step.
- **Voice clip per step:** the relative's phone records the helper's incoming voice from the moment a step's arrow is placed until the next arrow is placed, or for 10 seconds, whichever comes first. The helper sees a small "recording this step" dot.
- **Saving:** when the helper taps Save guide (or ends the call with steps placed), they type a short title. The guide is stored on the relative's phone (IndexedDB) with:
  - the title
  - each step's reference photo (about 640 px wide)
  - where the arrow sits in that photo
  - the voice clip
  - what's needed to recognize the object again (keypoints can be recomputed when the guide loads)

### 5.5 Replaying a guide (no call)
- **Opening it:** the home screen shows saved guides as big tiles with the step-1 photo. Tap one and the camera opens.
- **Lining up:** a faint outline of the object, taken from the reference photo's edges, shows how to hold the phone.
- **Recognition:** when the match passes its threshold, the arrow locks on, the helper's voice clip plays, and a big "Done, next step" button appears. The match must also pass a check that pointing at a *different* remote doesn't count.
- **Fallback:** every step has a "Show me the photo" button that shows the saved photo with the arrow drawn on it. It works even if recognition fails.
- **Offline:** the whole app is cached by a service worker, so replays work with no internet.

### 5.6 What each side sees (sketch)

Relative's phone during a call:
```
┌──────────────────────────┐
│ Connected to Rohan   End │
│                          │
│    (camera: the remote)  │
│                          │
│        1 ──►  ◯          │  ← big pulsing ring on the button
│                          │
│ Step 1 of 2              │
└──────────────────────────┘
```

Helper's laptop during a call:
```
┌───────────────────────────────────────────────┐
│ Helping Mom · 0:42 · mic on               End │
│ ┌─────────────────────────────┐   Steps        │
│ │                             │   1  done       │
│ │  live camera, tap to place  │   2  showing now│
│ │  an arrow                   │                 │
│ └─────────────────────────────┘   Undo          │
│                                   Save guide    │
└───────────────────────────────────────────────┘
```

### 5.7 Rules for the relative's side
- Text 20 px or larger, buttons 56 px or larger, high contrast.
- One action per screen, in portrait.
- No technical words. Say "Let PointHere use your camera so Rohan can see what you see", never "permissions" or "WebRTC".
- Sound plays only after the relative taps something, because Safari blocks sound before a tap.

### 5.8 Logging for the test
Both pages keep a timestamped event log:
- session started, joined
- arrow placed, locked, lost, found again
- step done, call ended
- replay started, replay step, replay finished

It can be exported as a JSON file from a small hidden menu, and the test numbers are worked out from it. No video is saved.

## 6. Testing (this is one of the four judging criteria)

### 6.1 Engineering checks
- **Unit tests** for the math: converting coordinates between video, screen and reference photo; mapping points through a homography; scoring the patch search.
- **Tracking accuracy on recordings:**
  - Record about 6 short phone videos: a remote, a router label, a thermostat, a TV screen; held by hand, with shaking, tilting and moving closer.
  - Mark the true button position by hand every 10th frame.
  - Run the tracker on them without a browser window and report:
    - the share of frames where the arrow is within one button width
    - how often the arrow hid itself
    - how often it was wrong while showing
  - Rerun after every tracker change.
- **Recognize-later check:** for each object, one reference photo plus about 10 more from other angles, other lighting and other times of day. Report the match rate and the false-match rate. A different remote must not bring up the arrows.
- **Connection check on day one:** the laptop and the iPhone on the same Wi-Fi, then the iPhone on cell data.

### 6.2 User test with real people
- **Who:** 4–6 people who would really call for help: parents, grandparents, neighbors, ideally 50+ or people who call themselves "not techy". Rohan or a friend helps from another room.
- **Tasks:** safe, reversible tasks on their own devices. For example:
  - switch the TV input, or turn on TV captions
  - set the microwave clock
  - change the thermostat temperature
  - find the Wi-Fi password on the router label and read it out

  Nothing that could knock out service: no router resets, no factory resets.
- **Design:** each person does 2 tasks over a normal voice call and 2 with PointHere. Which tasks get which method swaps from person to person. Later the same day, they redo one PointHere task alone from the saved guide, and one phone-call task alone from memory.
- **Measures:**
  - time to finish
  - wrong presses, counted by an observer
  - whether they finished alone later
  - a 1–5 "how easy was that?" rating
  - what they said
- **Iteration:** test the first 2 people (Saturday), fix the biggest problem, then test the rest (Sunday, and Monday evening if needed). Write down what changed and why. This is the "what changed after your first test" part of the video.
- **Consent:** ask every tester before filming. Film only hands and the device if they prefer.

## 7. Submission package
- **Live link** on GitHub Pages and a **public GitHub repo**. The README covers how to run it, how it's built, and the test results.
- **A 2–3 minute video:**
  - the phone-call frustration
  - the moment the arrow sticks to the real button
  - a replay with no call
  - the test numbers
  - what changed after the first test
  - one choice explained (why tracking runs on the phone, or why there's no AI)
- **The Devpost write-up:**
  - problem
  - demo
  - what was built and tested
  - credits (OpenCV.js, PeerJS and any other libraries; Claude Code and Gemini, with what each did)
  - who did what

## 8. Build order and what gets cut first
1. **Day-one spike (throwaway):**
   - a call between laptop and phone, on Wi-Fi and on cell data
   - a tap that turns into an arrow that tracks on Rohan's real remote

   If either fails badly, fix it or rethink before building the rest.
2. **Live session end to end:** join, video, audio, arrows, step list.
3. **Saved guides:** replay with recognition, and the photo fallback.
4. **Voice clips** per step.
5. **Polish** the relative's screens, and offline caching.
6. **Testing:** engineering checks, the user test and the changes it leads to.
7. **Submit:** the video, the write-up, and submission by Tuesday afternoon, Dec 15, not at 11pm.

**Cut first if time runs short:**
- voice clips (the photo and arrow still work)
- guides that span several objects
- the helper seeing the tracked arrows
- sending a saved guide to another phone

## 9. Left to the builder
- The exact tracking library, its settings and thresholds.
- Code layout and tooling. Plain ES modules with a small Node test runner, as in Mimic, are preferred.
- How to serve https during development (GitHub Pages deploys, or a tunnel).
- The visual style, within the rules in 5.7.
- A backup matchmaking server if PeerJS's free one is unreliable.

## 10. Calls Claude made that Rohan should check
- One step at a time during a call (5.1).
- The relay key, if one is needed, is pasted on the helper's laptop and never stored in the repo. Wi-Fi only is acceptable for testing (section 3).
- The working name **PointHere** is Gemini's. It can change.
- The helper's first name shows on the relative's screen ("Connected to Rohan").
- Only Rohan's iPhone (Safari) and Chrome on Windows are tested for sure.
- Testing happens Saturday Dec 12 and Sunday Dec 13 (a second round Monday evening if needed), with people Rohan recruits.
