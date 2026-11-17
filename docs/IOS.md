# Kinora on iPhone: RAW camera app

The iPhone app is the same Kinora web app, bundled into a native shell
(Capacitor) with one native addition: a **RAW camera** written in Swift
(`ios/App/App/KinoraCameraPlugin.swift`).

What the native camera does that a browser can't:

- **Live film look in the viewfinder** (Shoot v2): camera frames go through a
  Core Image colour cube carrying the chosen look and are drawn on the GPU behind
  the web controls. On iPhones that record **Apple Log** (iPhone 15 Pro and
  later) the feed is log and the cube decodes it, so the look sees the full
  range; elsewhere the feed is Rec.709 video. "See it after" shows the plain feed.
- **Shoots Apple ProRAW or Bayer RAW** (`AVCapturePhotoOutput`), or HEIF, and
  saves a **graded copy** to Photos alongside it.
- **Records video with the look baked in** (picture only, saved to Photos).
- **Develops RAW on the phone** with Core Image's RAW filter, with Apple's
  tone curve, sharpening and local tone mapping switched off. The Lab gets
  untouched scene light, one stop darker so highlights keep their headroom,
  and applies Kinora's film looks to that.
- **Keeps the original** `.dng` in the app's Documents/Kinora folder (visible in
  the Files app if file sharing is enabled; see "Next steps").
- **Manual controls**: exposure compensation in the UI today; ISO, shutter,
  focus and white-balance lock are in the native API (`setControls`) for the
  next UI pass.
- **Saves finished photos and videos to Photos**; LUT files open the share sheet.

The Lab, looks, analyzer and exports run offline on the phone. Account
features (sign-in, saved LUTs on the server) call the hosted API.

## Phase 3: get Kinora on your iPhone (start here)

Four ways, from quickest to the real thing. Branch: `claude/ios`.

### A. In Safari on your iPhone (works today)

With the dev server running on your Mac and the phone on the same Wi-Fi, open
**http://100.110.66.145:5050** (your Mac's address; it can change when you
change networks: `ipconfig getifaddr en0`). Share → **Add to Home Screen**
opens it full-screen. Not available this way: the camera (Safari only allows
it on https pages), haptics, and photo locations for Trips.

### B. In a simulated iPhone on GitHub (no Mac setup, no Apple account)

Builds the real native app on GitHub's Macs, taps through it and gives you
screenshots and a video. Needs the `claude/ios` branch pushed to
`Maleek23/kinora-app`, then Actions → **Kinora iOS (Simulator test)** → Run
workflow on `claude/ios`. Details: "Test in the iPhone Simulator on GitHub" below.

### C. On your own iPhone with Xcode and a free Apple ID

1. **Make room.** Xcode plus the iOS simulator need about 40 GB free; check
   with Apple menu → About This Mac → More Info → Storage.
2. **Install Xcode** from the Mac App Store and open it once (it installs extra
   components; choose iOS when it asks which platforms).
3. **Point the command line at Xcode** (asks for your Mac password):

   ```bash
   sudo xcode-select -s /Applications/Xcode.app/Contents/Developer
   ```

4. **Build and open the project:**

   ```bash
   cd ~/Downloads/Kinora/kinora-app && git switch claude/ios && bash scripts/ios-setup.sh
   ```

5. Follow "Install on your iPhone" below: sign in with your Apple ID in Xcode
   (Personal Team), pick your iPhone, press ▶. A free install lasts 7 days.

### D. TestFlight (to share it, or keep it longer than 7 days)

Checklist, in order:

- [ ] Apple Developer Program ($99/year), approved.
- [ ] Bundle ID registered (`app.kinora.camera`, or your own).
- [ ] App record in App Store Connect (name, SKU, primary language).
- [ ] App Store Connect API key added to GitHub (environment `kinora-ios`,
      see "No-Xcode route" below), or archive from Xcode instead.
- [ ] App icon and launch screen: already in `ios/App/App/Assets.xcassets`
      (from `npm run brand:icons`).
- [ ] Version and build number: `MARKETING_VERSION` / `CURRENT_PROJECT_VERSION`
      (start at 1.0 / 1; raise the build number for every upload).
- [ ] App Privacy answers in App Store Connect match `PrivacyInfo.xcprivacy`
      (table under "App Store review" below).
- [ ] Export compliance: the app declares no non-exempt encryption
      (`ITSAppUsesNonExemptEncryption` = NO).
- [ ] No web purchases in the app (guideline 3.1.1): Plans shows no prices,
      onboarding skips the plan step, pack cards and Founder deal are hidden.
- [ ] Account deletion works in the app (Settings → Delete account).
- [ ] The hosted API the app talks to is your own deployment
      (`API_BASE` in `client/src/lib/native/platform.ts`, or `VITE_API_BASE`
      at build time), and it allows `capacitor://localhost` with credentials.
- [ ] Feature flags for this build decided (`VITE_FLAGS="trips,guess"` turns
      the Labs extras on; leave unset to ship without them).
- [ ] TestFlight "What to test" note written (the checklist under "What to test").

**What the native app adds over Safari:** the RAW camera with the live look,
the Taptic Engine for haptics (`@capacitor/haptics`), a status bar that
follows Kinora's skin (`@capacitor/status-bar`), saving to Photos, and, once
the photo picker reads them, photo locations for Trips.

## No-Xcode route: cloud build to TestFlight (recommended)

GitHub builds the app on its own Macs and uploads it to TestFlight. You never
open Xcode. Each build installs from the TestFlight app and lasts 90 days.

**1. Join the Apple Developer Program** ($99/year):
https://developer.apple.com/programs/enroll/ — sign in with your Apple ID,
enrol as an individual (or as your company if you have a D-U-N-S number).
Approval usually takes a day or two.

**2. Find your Team ID:** https://developer.apple.com/account → Membership
details → *Team ID* (10 characters).

**3. Create the app record** in App Store Connect
(https://appstoreconnect.apple.com → Apps → **+** → New App):
- Platform iOS, Name "Kinora" (pick another if taken, e.g. "Kinora Camera").
- Bundle ID: you need one registered first. Go to
  https://developer.apple.com/account/resources/identifiers → **+** → App IDs →
  App → Description "Kinora", Explicit Bundle ID `app.kinora.camera`
  (if that's taken, use something like `com.yourname.kinora` and set it as the
  `KINORA_BUNDLE_ID` variable in step 5). Leave capabilities as they are.
- SKU: anything, e.g. `kinora-ios`.

**4. Create an App Store Connect API key** (lets GitHub sign and upload):
App Store Connect → Users and Access → **Integrations** → App Store Connect
API → Team Keys → **+**. Name "GitHub Kinora", Access **Admin**. Download the
`.p8` file (Apple only lets you download it once) and note the **Key ID** and
the **Issuer ID** shown above the list. Never paste these anywhere but GitHub.

**5. Add them to GitHub** (only the `kinora-ios` workflow can read them):
https://github.com/Maleek23/kinora-app/settings/environments → **New
environment** → name it `kinora-ios` → *Environment secrets* → add:

| Secret | Value |
|---|---|
| `ASC_KEY_ID` | Key ID from step 4 |
| `ASC_ISSUER_ID` | Issuer ID from step 4 |
| `ASC_KEY_P8` | open the `.p8` file in TextEdit and paste the whole text, including the BEGIN/END lines |
| `APPLE_TEAM_ID` | Team ID from step 2 |

If you used a different bundle ID, also add an *Environment variable*
`KINORA_BUNDLE_ID` with that value. To point the app at a different server
than `chroma-lab-preview.onrender.com` (sign-in and accounts go through it),
add an *Environment variable* `KINORA_API_BASE`, e.g. `https://api.example.com`.

**6. Run the build:** https://github.com/Maleek23/kinora-app/actions →
**Kinora iOS (TestFlight)** → **Run workflow** (branch
`claude/ios`, or `main` once it's merged). It takes about 10–20 minutes. After that,
every push that changes the app builds and uploads automatically.

**7. Add yourself as a tester** (once): App Store Connect → Apps → Kinora →
**TestFlight** → Internal Testing → **+** → group name "Me" → add yourself.
Internal testers (up to 100 people on your App Store Connect team) need no
Apple review. If App Store Connect asks about export compliance, the app
already answers "no non-exempt encryption" in its Info.plist.

**8. Install on your iPhone:** install **TestFlight** from the App Store,
sign in with the same Apple ID, and Kinora appears once Apple finishes
processing the build (5–30 minutes; App Store Connect emails you). Tap
Install. To let people outside your team test, add an External group; the
first build for that group goes through a short Apple beta review.

If a run fails, the log's last step shows the error. Paste it to Claude.

## Test in the iPhone Simulator on GitHub (no Mac, no Apple account)

The **Kinora iOS (Simulator test)** workflow
(`.github/workflows/kinora-ios-simulator.yml`) builds the app on a
GitHub-hosted Mac, opens it in a simulated iPhone, taps through the main
screens and saves screenshots and a video for you to download. It needs no
Apple Developer account, no signing and no secrets.

What it walks through (the steps are Maestro flows in `.maestro/`):

| Step | What it does | Screenshot(s) |
|---|---|---|
| 01 Home | First run: the Darkroom landing, **Open app**, Home with its first tip, then Home | `01a-landing`, `01b-home-tour`, `01c-home` |
| 02 Develop | Home → **Edit a photo** → **Try the sample photo** (skips the Develop tips) | `02a-develop-gallery`, `02b-develop-sample-photo` |
| 03 Looks | The Looks tab, rendered on the device | `03-looks` |
| 04 Library & Me | Library, Me, then the **Darkroom Red** skin and back | `04a-library`, `04b-me`, `04c-me-darkroom-red` |
| 05 Export | Looks → a look → **Get the LUT** (opens Export) | `05a-look-page`, `05b-export-screen` |
| 06 Shoot | Opens the camera; the simulator has none, so it checks the friendly message | `06-shoot` |
| 07 Compare | Home → **Compare looks** | `07-compare` |

There is also `00-first-launch` (taken right after install) and a video,
`walkthrough.mp4`, of the whole walkthrough.

### Run it

1. On GitHub, open the repository's **Actions** tab.
2. In the left list pick **Kinora iOS (Simulator test)**.
3. Click **Run workflow** (top right of the list), keep the branch (e.g.
   `main`), optionally type a simulator name such as `iPhone 16`, and press the
   green **Run workflow** button. A run takes roughly 15–30 minutes.

It also runs by itself on pushes to `main` or any `kinora…` branch, and on pull
requests, when files under `ios/`, `client/` or `.maestro/` change.

The workflow file has to be on the repository's default branch (`main`) for
GitHub to show **Run workflow**; it already is in `Maleek23/kinora-app`.

### Download the screenshots and video

Open the finished run (Actions → the run's title). At the bottom of the page,
under **Artifacts**:

- **kinora-ios-simulator-screenshots-and-video**: a zip with all the PNG
  screenshots and `walkthrough.mp4`.
- **kinora-ios-simulator-logs**: the Xcode build log (`logs/xcodebuild.log`),
  the app's device log, and one folder per Maestro step (`maestro/<step>/`) with
  its log, JUnit report and, if it failed, the screenshot Maestro took at the
  moment it failed.

Artifacts are kept for 14 days.

### Read the results

The run's summary page shows a table with **pass** or **FAIL** for each part:
web build, Xcode build, install and launch, Maestro install, each walkthrough
step, and whether the video was recorded.

- **Xcode build FAIL**: the Swift code didn't compile. The error lines are at
  the end of the "Build for the simulator" step and in `logs/xcodebuild.log`.
  Paste them to Claude.
- **A Maestro step FAIL**: the app ran but a screen or button wasn't where the
  step expected it. Look at that step's failure screenshot in the logs
  artifact. It's either a real bug (e.g. a screen didn't open) or the step's
  text no longer matches a label that changed in `client/src`; the comment at
  the top of each `.maestro/*.yaml` file says which labels it relies on.
- **Maestro install FAIL**: the job still takes a screenshot every 5 seconds
  (`fallback-01.png` …) so you see the app start, and the video still records.
- Two commands are marked optional because they may not be reliable in the
  simulator: tapping **Skip** on the tips (they only show the first time) and
  waiting for the exact camera message in step 06 (it depends on what the
  simulator reports). Check those screenshots by eye.

### Cost

- **Public repository**: free. Standard GitHub-hosted runners, macOS included,
  cost nothing in public repositories
  ([GitHub Docs: how Actions use is measured](https://docs.github.com/en/billing/concepts/product-billing/github-actions)).
- **Private repository**: macOS time comes out of the account's free monthly
  Actions allowance at the macOS rate, $0.062 a minute against $0.006 for
  Linux, so a macOS minute uses about 10 times as much
  ([GitHub Docs: Actions runner pricing](https://docs.github.com/en/billing/reference/actions-runner-pricing)).
  GitHub now states the allowance as money: $12 a month on GitHub Free and
  $18 on Pro or Team (at the Linux rate that works out to the familiar 2,000
  and 3,000 minutes). That is roughly 190 macOS minutes a month on Free, or about 6–10 runs of this
  workflow. A 25-minute run costs about $1.55 once the allowance is used up,
  and only if a payment method and spending limit allow it. Without one, runs
  stop when the allowance runs out.
- To keep a private repository cheap, run it by hand (Run workflow) rather
  than on every push, or remove the `push:` block from the workflow.

### What the simulator can't tell you

- **No real camera.** The simulator has no camera, so Shoot only shows its
  "No camera found" message. RAW, ProRAW, Apple Log, the live look and video
  recording all need a real iPhone (TestFlight route above).
- **Not real speed.** The simulator runs on the Mac's CPU and GPU, so frame
  rates, export times and memory use say nothing about a phone.
- **WebGL differs.** The web view's WebGL runs through the Mac's graphics, not
  an iPhone GPU. Precision, texture-size limits and colour output can differ,
  so judge colour on a real phone, not from these screenshots.
- No Photos saving, share sheet, haptics or real permission prompts are
  checked; the account features depend on the hosted API being reachable.

## Xcode route (alternative)

### One-time setup on your Mac

1. **Install Xcode** from the Mac App Store (free, large download). Open it once
   and let it install its extra components.
2. **Install Node.js 20 or newer** from https://nodejs.org (if `node -v` fails).
3. **Get the code**: you already have it in `~/Downloads/Kinora/kinora-app`
   (branch `claude/ios`). On another Mac: `git clone https://github.com/Maleek23/kinora-app`
   and check out `claude/ios`.
4. Run:

   ```bash
   bash scripts/ios-setup.sh
   ```

   This installs packages, builds the web app, copies it into the iOS project
   and opens Xcode.

## Install on your iPhone

1. Plug the iPhone into the Mac with a cable and tap **Trust** on the phone.
2. On the iPhone: **Settings › Privacy & Security › Developer Mode** → on
   (the phone restarts). This option appears after the first time Xcode sees it.
3. In Xcode, select the **App** project in the left sidebar → target **App** →
   **Signing & Capabilities**:
   - Tick **Automatically manage signing**.
   - **Team**: choose your Apple ID. If it's not listed: Xcode › Settings ›
     Accounts › **+** › Apple ID, sign in, then choose "(Personal Team)".
   - If Xcode says the bundle identifier is taken, change
     `app.kinora.camera` to something unique, e.g. `app.kinora.camera.yourname`.
4. At the top of the Xcode window, pick **your iPhone** as the run destination.
5. Press **▶ Run**.
6. The first time, the iPhone will refuse to open it: go to **Settings ›
   General › VPN & Device Management**, tap your Apple ID under Developer App,
   and **Trust** it. Open Kinora again.

**Free Apple ID vs paid developer account**

| | Free Apple ID (Personal Team) | Apple Developer Program ($99/year) |
|---|---|---|
| Run on your own iPhone | Yes | Yes |
| How long the install lasts | 7 days, then press ▶ again | 1 year |
| Give it to testers (TestFlight) | No | Yes |
| App Store | No | Yes |

The free route is enough to test everything.

## Shooting RAW

- ProRAW needs an iPhone 12 Pro or newer **Pro** model. Other iPhones offer
  **RAW** (Bayer) on the main camera, or HEIF.
- In the app: **Shoot** tab → choose **ProRAW / RAW / HEIF** at the top →
  pick a lens (0.5× / 1× / Tele) → pick a look (it shows live) → shoot.
- The shot lands in Develop marked **RAW**. Open it: the look is applied to the
  untouched sensor data, and every slider still works. A graded JPEG of the same
  shot also goes to **Photos**.
- **Video**: switch the mode to **Video** and press record; the clip is saved to
  Photos with the look baked in (colour only, no sound yet).
- Export a finished photo: it's saved straight to **Photos**.

## What to test (checklist)

1. App opens, Home, Shoot and Develop work with no network (turn on Airplane Mode).
2. Camera tab: live preview shows, lens buttons switch lenses, exposure −/+ works.
3. ProRAW shot (Pro iPhones): appears in Develop with a RAW badge; looks apply;
   highlights in a bright sky recover when you lower Exposure.
4. RAW (Bayer) shot and HEIF shot both import.
5. Compare a ProRAW shot with the same scene from Apple's Camera app: Kinora's
   should look flatter/more natural before a look, filmic after.
6. Export photo → it appears in Photos. Export a LUT → the share sheet opens.
7. Video: import a clip from Photos in Develop and export it; it lands in Photos.
8. Match a look in Look Lab from 3–5 reference photos and apply it to a RAW shot.

### Shoot v2 (live look) — test on the phone

1. **Live look speed**: open Shoot, pick K-1 then N-500T. The viewfinder should
   update within a fraction of a second and stay smooth (target 30 fps). Move the
   phone quickly: frames may drop, but it shouldn't stutter or lag behind.
2. **Badge**: top left shows "Live look · Apple Log" on iPhone 15 Pro / 16 Pro /
   17 Pro, or "Live look" on other iPhones. "See it after" removes the look.
3. **Apple Log**: on a 15 Pro or later, bright skies should still roll off softly
   in the viewfinder (log keeps the highlights). If ProRAW disappears from the
   format picker on your phone, the app falls back to the normal feed to keep
   ProRAW: the badge then reads "Live look".
4. **RAW + graded**: take a ProRAW shot. Photos gets a graded JPEG; Develop gets
   the RAW. Open the RAW in Develop with the same look: colour should match the
   graded JPEG (Develop adds grain/halation texture; the JPEG is colour only).
5. **Viewfinder vs result**: the live view should look close to the graded
   JPEG. Small differences are expected: the viewfinder is the video feed, the
   JPEG is the developed photo.
6. **Video**: record 10 s, stop. A clip with the look appears in Photos, upright,
   not mirrored on the back camera (mirrored on the front, like a selfie view).
7. **Strength** slider in Shoot changes the live look and the graded copy.
8. **Cine Print and Film**: in Shoot pick Styles › Cine Print › CP-02, then
   CP-18 (bleach bypass), then Film › Cinema › N-500T and Styles › Film › Neon
   Drugstore. Each should change the live colour; the note under the strip reads
   "Live preview shows colour; texture … is added when you develop".

### What the live view carries (and what waits for Develop)

The live and still cubes are baked in JS from the same pipeline as Develop
(`bakeLiveCube` → `bakeLogLut` → `transformScene`; `bakeStillCube` → `bakeLut`),
so every look the strip offers is in the viewfinder with no Swift change:

- In the cube (colour): the film stock or style, the Cine Print recipes
  (negative, print stock, push/pull, bleach bypass, flashing, printer lights),
  any Print Lab override in the params, the grade, look strength and the
  colour-only skin tools (skin line and warmth, skin brightness / saturation / tint).
- Only after developing (spatial, need the whole frame or a face mask): grain,
  halation, bloom, light leaks (Neon Drugstore's edge burn), softness, skin
  protect, deep skin detail and skin auto balance. The shot is handed to Develop
  with the look's full params, so they are applied there. The graded JPEG saved
  to Photos and recorded video are colour only.

No Swift patch is needed for this. Showing texture live would mean a second
Core Image pass in `KinoraCameraPlugin.swift` (e.g. a noise image blended per
frame for grain, `CIBloom` on a highlight key for halation); it is left out
until it can be built and timed on a phone.

### Points in the Swift code that could not be checked without Xcode

- `CIColorCube` with colour management off (`workingColorSpace: NSNull()`,
  `CIRenderDestination.colorSpace = nil`, `CIImage(cvPixelBuffer:options:[.colorSpace: NSNull()])`)
  is used so code values map straight through; if colours look washed out or too
  contrasty, colour management is being applied somewhere and that's the place to look.
- BGRA frames from `AVCaptureVideoDataOutput` while the device is in Apple Log:
  expected to carry Apple Log code values; not verified on a device.
- Apple Log selection: `sessionPreset = .inputPriority`, a format whose
  `supportedColorSpaces` contains `.appleLog` (largest up to 4K), and
  `activeColorSpace = .appleLog`. Whether ProRAW stays available and whether
  photos are affected by the log colour space is device-dependent; the code
  falls back to the normal feed if ProRAW would be lost.
- `MTKView` drawn on demand at 30 fps from the latest frame with Core Image on
  Metal (`startTask(toRender:to:)`), placed behind the transparent web view.
- Video: `AVAssetWriter` (HEVC, or H.264 if HEVC can't be applied) fed with the
  graded frames; no audio track yet.
- Graded still: the developed sRGB image through the still cube, saved via
  `PHAssetCreationRequest`; written synchronously after the RAW is stored.

## Updating after code changes

```bash
git pull
npx vite build && npx cap sync ios
```

Then press ▶ in Xcode again.

## Troubleshooting

- **"No signing certificate" / "Failed to register bundle identifier"**: set a
  Team (step 3 above) and make the bundle identifier unique.
- **"Untrusted Developer" on the phone**: Settings › General › VPN & Device
  Management › Trust.
- **Developer Mode missing**: connect the phone to Xcode once, then look again.
- **Black screen in the camera**: allow camera access in Settings › Kinora.
- **The app shows an old version**: run `npx vite build && npx cap sync ios`
  before pressing ▶.
- **Sign-in doesn't stick in the app**: the hosted API uses browser cookies;
  cross-site cookies from the app need server CORS/cookie settings (see
  "Next steps"). The Lab doesn't need an account.

## App Store review: purchases, privacy and account deletion

**Plans are bought with Apple in the app.** Plus and Pro use StoreKit 2
(`ios/App/App/KinoraStorePlugin.swift`, `client/src/lib/native/store.ts`). Web
purchases stay hidden in the app (`hideWebPurchases()`): no Stripe, no LUT
packs, no Founder deal, no links to buy elsewhere (guidelines 3.1.1, 3.1.3).
Anything bought on the web still shows up after sign-in. Every App Store
purchase is confirmed by the server with Apple before the plan changes
(`server/features/commerce/apple.ts`), and lands only on the Kinora account it
was bought for. Restore Purchases, the renewal terms and the Terms/Privacy
links are on the Plans screen, as App Review expects.

### App Store Connect: set up the subscriptions (once)

1. **Agreements:** App Store Connect → Business → accept the Paid Apps
   agreement and add bank and tax details. Subscriptions don't load until it's active.
2. **Subscription group:** Apps → Kinora → Subscriptions → **+** group named
   `Kinora`. Add four auto-renewable subscriptions with exactly these product IDs:

   | Product ID | Plan | Duration | Price (US) | Introductory offer |
   |---|---|---|---|---|
   | `app.kinora.plus.yearly` | Plus | 1 year | $39.99 | Free trial, 1 week |
   | `app.kinora.plus.monthly` | Plus | 1 month | $4.99 | none |
   | `app.kinora.pro.yearly` | Pro | 1 year | $79.99 | Free trial, 1 week |
   | `app.kinora.pro.monthly` | Pro | 1 month | $9.99 | none |

   Rank Pro above Plus in the group (so moving between them is an
   upgrade/downgrade). Give each a display name, description and the review
   screenshot Apple asks for (a screenshot of the Plans screen is fine).
3. **In-App Purchase key** (lets the server ask Apple about purchases): Users
   and Access → Integrations → **In-App Purchase** → **+**. Download the `.p8`
   once. Set on the server: `APPLE_IAP_KEY_ID`, `APPLE_IAP_ISSUER_ID` (shown on
   that page), `APPLE_IAP_KEY_P8` (the whole file text), and `APPLE_BUNDLE_ID`
   if yours isn't `app.kinora.camera`.
4. **Server notifications:** Apps → Kinora → App Information → App Store Server
   Notifications → Version 2, Production and Sandbox URL:
   `https://<your server>/api/iap/apple/notifications`. Renewals, expiry and
   refunds then update plans on their own.
5. **Test:** in TestFlight, purchases use the sandbox and cost nothing. Settings →
   App Store → Sandbox Account lets you use a sandbox tester from Users and
   Access → Sandbox. A sandbox year lasts about an hour, so renewals and the
   trial's end can be tested in an afternoon.

**Account deletion** (5.1.1(v)): Settings → Delete account (`POST /api/account/delete`).

**Privacy manifest:** `ios/App/App/PrivacyInfo.xcprivacy`. App Store Connect →
App Privacy should match it:

| Data type | Collected | Linked to the person | Tracking | Purpose |
|---|---|---|---|---|
| Contact Info → Email Address | Yes (accounts) | Yes | No | App Functionality |
| Purchases → Purchase History | Yes | Yes | No | App Functionality |
| User Content → Other User Content (feedback, screenshots) | Yes | Yes | No | App Functionality |
| Usage Data → Product Interaction (anonymous counts) | Yes | No | No | Analytics |
| Photos or Videos | No: developed on the device; Look Lab references are processed for that request and not stored | | | |

Everything else (location, contacts, identifiers, diagnostics, financial info):
not collected. Card details stay with Stripe on the web or with Apple in the
app, never with Kinora.

## Known limits / next steps

- The live look is colour only: grain, halation and other texture are applied
  in Develop (and in the browser camera), not in the native viewfinder yet.
- Video records picture only; sound and an "Apple Log ungraded + .cube sidecar"
  mode (for grading in Resolve) are the next video steps.
- Manual ISO / shutter / focus / white balance exist in the native API but
  only exposure compensation has UI so far.
- The developed image handed to Develop is 8-bit, long edge 4032 px; the
  full-resolution DNG is kept in the app's Documents/Kinora folder.
- To browse those DNGs in the Files app, add `UIFileSharingEnabled` and
  `LSSupportsOpeningDocumentsInPlace` (both `YES`) to `ios/App/App/Info.plist`.
- Account features in the app need the server to allow the app's origin
  (`capacitor://localhost`) with credentials and `SameSite=None; Secure`
  session cookies.
- Shoot modes on iPhone: the look dial, the exposure dial (it calls the
  existing `setControls({ exposureBias })`) and Roll mode work on the JS side,
  with no Swift changes. Not on iPhone yet: Reel and the clip diary (they need
  clip recording with sound from the plugin), the light meter (it needs
  viewfinder frames in JS), and native haptics (the dials call
  `navigator.vibrate`, which iOS Safari/WKWebView ignores; adding
  `@capacitor/haptics` would make the detents tick). None of this has been run
  on a device.
- This Swift code was written without a compiler available; if Xcode reports
  an error, copy it to Claude and it will be fixed.
