# Kinora on iPhone: RAW camera app

The iPhone app is the same Kinora web app, bundled into a native shell
(Capacitor) with one native addition: a **RAW camera** written in Swift
(`ios/App/App/KinoraCameraPlugin.swift`).

What the native camera does that a browser can't:

- **Shoots Apple ProRAW or Bayer RAW** (`AVCapturePhotoOutput`), or HEIF.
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
https://github.com/Viral-Ad-Media/Agentor-AI/settings/environments → **New
environment** → name it `kinora-ios` → *Environment secrets* → add:

| Secret | Value |
|---|---|
| `ASC_KEY_ID` | Key ID from step 4 |
| `ASC_ISSUER_ID` | Issuer ID from step 4 |
| `ASC_KEY_P8` | open the `.p8` file in TextEdit and paste the whole text, including the BEGIN/END lines |
| `APPLE_TEAM_ID` | Team ID from step 2 |

If you used a different bundle ID, also add an *Environment variable*
`KINORA_BUNDLE_ID` with that value.

**6. Run the build:** https://github.com/Viral-Ad-Media/Agentor-AI/actions →
**Kinora iOS (TestFlight)** → **Run workflow** (branch
`claude/optimistic-brown-k9fbyi`). It takes about 10–20 minutes. After that,
every push that changes the app builds and uploads automatically.

**7. Install on your iPhone:** install **TestFlight** from the App Store,
sign in with the same Apple ID, and Kinora appears once Apple finishes
processing the build (5–30 minutes; App Store Connect emails you). Tap
Install. To let others test, add them in App Store Connect → TestFlight.

If a run fails, the log's last step shows the error. Paste it to Claude.

## Xcode route (alternative)

### One-time setup on your Mac

1. **Install Xcode** from the Mac App Store (free, large download). Open it once
   and let it install its extra components.
2. **Install Node.js 20 or newer** from https://nodejs.org (if `node -v` fails).
3. **Get the code**: clone the repository and check out the
   `claude/optimistic-brown-k9fbyi` branch, then `cd chromatic-lut-tool`.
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
- In the app: **Camera** tab → choose **ProRAW / RAW / HEIF** at the top →
  pick a lens (0.5× / 1× / Tele) → pick a look → shoot.
- The shot lands in Develop marked **RAW**. Open it: the look is applied to the
  untouched sensor data, and every slider still works.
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

## Known limits / next steps

- The viewfinder shows the plain camera feed ("see it after"); the look is
  applied once the shot is developed. A live film preview needs a Metal
  preview path.
- Manual ISO / shutter / focus / white balance exist in the native API but
  only exposure compensation has UI so far.
- The developed image handed to Develop is 8-bit, long edge 4032 px; the
  full-resolution DNG is kept in the app's Documents/Kinora folder.
- To browse those DNGs in the Files app, add `UIFileSharingEnabled` and
  `LSSupportsOpeningDocumentsInPlace` (both `YES`) to `ios/App/App/Info.plist`.
- Account features in the app need the server to allow the app's origin
  (`capacitor://localhost`) with credentials and `SameSite=None; Secure`
  session cookies.
- This Swift code was written without a compiler available; if Xcode reports
  an error, copy it to Claude and it will be fixed.
