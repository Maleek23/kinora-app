# First launch: what a newcomer sees, and what to cut

**Date:** 16 December 2026
**Branch:** `claude/first-launch-audit`, cut from `claude/speed`, which has PRs #14–#19 stacked.
**How this was tested:**
- A clean browser with no saved data, at phone size (390 × 844), in the dark theme.
- The app ran from the working tree (`npm run dev`, empty test data folder).
- I tapped through it the way someone who has never heard of film stocks would.
- Screenshots are in [`first-launch-audit/`](first-launch-audit/).

This report proposes changes only. No UI code was changed.

## Short answer

The app's front door works better than expected:
- Onboarding renders real looks on real photos.
- After onboarding, Home opens on one clear card, **Start here · Edit your first photo**.
- Library has a clear empty state, and the privacy wording ("Nothing uploads") is everywhere.

A newcomer gets lost **after** that first tap, at three points:

1. **Export starts on the wrong thing.** You edit a photo, tap Export, and the screen opens on *"LUT for your editor · Ready for CapCut · .cube · Rec.709 · 33³"*. Saving the photo is a separate option on that dial, labelled *Photo · finished photo*. Someone who wanted their photo back has to know to turn the dial.
2. **The look picker opens on all 151 looks**, in both the editor and the camera. The filter chips are *All 151 · Film 37 · Signature 1 · Styles 95 · Bodies 6 · Digital 2 · Classic 10 · Seasonal 季節 1*. Codes like N-250D, X-200T and CP-07 mean nothing to someone new.
3. **"Darkroom" means three different things.** It is the subtitle on Home's header (*KINORA darkroom*), the name of the community feed tab, and the name of a colour theme. The tab bar also has **Library**, which is where the editor lives.

## The newcomer's path today

### iPhone app: first open goes to onboarding (`/start`)

| # | Screen | What it asks | Taps |
|---|---|---|---|
| 1 | [Landing](first-launch-audit/01-landing.jpg): "A film lab in your phone." | Start developing / Open app / Log in | 1 |
| 2 | [Intro carousel](first-launch-audit/02-intro-carousel.jpg), 4 cards | Continue × 4. The cards mention a stock, the LCD, LUT, CapCut, Resolve, Apple Log, D-Log M and Look Lab | 4 |
| 3 | [Pick your vibe](first-launch-audit/03-pick-your-vibe.jpg) | Tap 3 of 9 rendered frames | 3 + 1 |
| 4 | [Try it on a photo](first-launch-audit/04-try-on-a-photo.jpg) | Your top look, on a sample or your own photo | 1 |
| 5 | [Your account](first-launch-audit/05-account.jpg) | Create one or continue without | 1 |
| 6 | [Choose your plan](first-launch-audit/06-plan.jpg) | **Plus is pre-selected**. The big orange button says "Continue with Plus" and "Maybe later" is small | 1 |
| 7 | [Make it yours](first-launch-audit/07-make-it-yours.jpg) | Camera, editor app, theme (Safelight / Darkroom Red / Contact Sheet), language | 1 |
| 8 | [Permission primers](first-launch-audit/08-permissions.jpg), 2 screens | Photos, then camera | 2 |
| 9 | [Home](first-launch-audit/09-home.jpg) | **Start here · Edit your first photo**, a 5-step checklist and pinned looks | — |

Reaching Home takes **15 taps**. *Skip* on any screen, or *Open app* on the landing page, gets there in 1 tap but drops the look picks.

### From Home to a saved photo

| # | Screen | Note | Taps |
|---|---|---|---|
| 10 | [Develop, empty](first-launch-audit/10b-develop-start.jpg) | Headline is *"Make a look once. Use it everywhere."*, followed by a paragraph about LUTs for 6 editors, phones, TVs and print. The tab bar highlights **Library**. One icon button has no label | 1 |
| 11 | System photo picker | | 1+ |
| 12 | [Editor](first-launch-audit/11-editor-look-tab.jpg) | Opens on the Look tab with **K-1** applied, not the look you picked in onboarding, and the strip set to *All 151*. The screen has 174 tappable things | — |
| 13 | [Export](first-launch-audit/13-export.jpg) | Opens on **CapCut LUT**. To save the photo, turn the dial to *Photo*, then export | 3 |

From a fresh install to a saved photo takes **about 20 taps**. 15 of those are onboarding, and the last two require knowing that the dial has a *Photo* setting.

### Other places a newcomer can wander into

- **[Create menu](first-launch-audit/10-create-sheet.jpg)** ("What are we making?") has 6 tiles:
  - *Edit a photo* and *Shoot* are clear.
  - *Continue editing* shows even when there is nothing to continue ("Nothing yet: start an edit").
  - *Make a look* and *Shared roll* both lead straight to a [sign-up wall](first-launch-audit/18-look-lab-signup.jpg) or a [sign-in card](first-launch-audit/19-shared-rolls.jpg) for someone without an account.
  - *Your trips* is empty until photos have locations.
- **[Darkroom tab](first-launch-audit/14-darkroom-tab.jpg)** is a social feed: For you / Following / Looks / Play. The name doesn't say that.
- **[Camera](first-launch-audit/17-camera.jpg)**:
  - The Photo / Roll / Reel modes have no explanation.
  - Three icon-only toggles (look on/off, Merge, sound) have no text labels.
  - The look strip opens on *All 151*.
- **[Me](first-launch-audit/16-me.jpg)** is clear: sign in, counts, plan, community, account.
- **[Library](first-launch-audit/15-library.jpg)** is clear: Photos / Rolls / Trips / Looks / Exports, with one button in the empty state.
- **The website landing page** (`/` on the web, before onboarding) is 7,300 px tall. Below the first screen it lists S-Log3, ARRI LogC4, HALD, Nuke, Flame and Baselight. That's right for colourists and too much for everyone else.

## Cut list, ranked

Each item names the problem, the proposed change and the files it touches. The first three cause the most confusion, and they are also the cheapest to fix.

1. **Export: open on "Save photo" for photos and videos.**
   - *Problem:* `defaultExportTarget()` returns CapCut (index 0) unless onboarding recorded Resolve or Final Cut, even when the open item is a photo.
   - *Change:*
     - For photos and videos, start on *Photo* (or *Video*) with a primary **Save photo** button.
     - Put "Take this look to your editor (LUT)" underneath it as the second option.
     - Keep the dial for LUT exports.
     - The post-export nudge (`PostExportPlans`, `ExportNudge`) can then offer the LUT and the plans.
   - *Files:* `client/src/lib/firstrun.ts` (`defaultExportTarget`), `client/src/pages/lab/develop/ExportScreen.tsx`, `client/src/pages/lab/develop/exportTargets.ts`.

2. **Look picker: start on "For you", not "All 151".**
   - *Problem:* 151 looks, nine filter chips and stock codes.
   - *Change:*
     - Open the strip on a *For you* set: the 3 onboarding picks plus 3 starters (for example Kinora Print, Soft Skin, Golden, Night Cine, Vivid, Mono), with *All 151* one tap away.
     - Move *Bodies, Digital, Classic, Seasonal* behind a *More* chip.
     - Lead each look with its plain name (Soft Skin) and keep the code second.
   - *Files:* `client/src/pages/lab/SectionChips.tsx`, the look strips in `client/src/pages/lab/Lab.tsx` (`DevLookStrip` and the main strip), `client/src/pages/lab/Camera.tsx`, `client/src/pages/lab/cameraLooks.ts`.

3. **Pick one meaning for "Darkroom".**
   - *Problem:* it is the Home header subtitle, the community tab and a theme.
   - *Change:*
     - Rename the tab to **Community**, or **Feed** if Play stays in it.
     - Keep *Darkroom* as the theme name, and drop it from Home's header (*KINORA* alone, or *KINORA film lab* as on the landing page).
   - *Files:* `client/src/components/shell/tabs.ts`, `client/src/components/shell/TabBar.tsx`, the Home header in `client/src/pages/user/DarkroomHome.tsx`, the community page header.

4. **Open a new photo in the look the person picked.**
   - *Problem:* the editor always starts on K-1, even after onboarding pinned, say, Night Cine first.
   - *Change:* start on the first pinned look. Fall back to K-1 when nothing is pinned.
   - *Files:* the new-photo params in `client/src/pages/lab/Lab.tsx`, `client/src/lib/firstrun.ts`.

5. **Shorten onboarding from 15 taps to about 6.**
   - Keep: landing → *Pick your vibe* → *Try it on a photo* → Home.
   - Move the account step and the plan step to after the first export, where `PostExportPlans` already exists, and **default the plan choice to Free**. Pre-selecting Plus before someone has used the app reads as pushy.
   - Move *Make it yours* (camera, editor app, theme, language) to Settings, or ask "What do you edit in?" only the first time someone exports a LUT.
   - The permission primers are fine. Show them when the camera or photo picker is first used, not during onboarding.
   - Cut the 4-card carousel, or reduce it to one card: the live render on the landing page already says what the cards say.
   - *Files:* `client/src/pages/onboarding/Onboarding.tsx`, `client/src/components/onboarding/PostExportPlans.tsx`.

6. **Create menu: show what a newcomer can actually do.**
   - *Change:*
     - With no account and no edits, show *Edit a photo* and *Shoot* as the two big tiles.
     - Show *Continue editing* only once there is something to continue.
     - Add a small "Needs a free account" note to *Make a look* and *Shared roll* instead of a surprise sign-up wall.
     - Hide *Your trips* until a photo has a location.
   - *Files:* `client/src/components/shell/TabBar.tsx` (the Create sheet entries, around line 140).

7. **Home checklist in plain words.**
   - *Change:* "Export a LUT" → "Save your first photo" (add "Use the look in your editor" later). "Shoot 3 frames on a roll" → "Shoot 3 photos with a look".
   - *Files:* `client/src/pages/user/DarkroomHome.tsx`.

8. **The empty Develop screen should talk about the photo, not the LUT.**
   - *Change:*
     - Change the headline to something like "Pick a photo to develop", with one sentence underneath, and keep **Import** and **Try the sample photo**.
     - Highlight *Home* in the tab bar while Develop is open from Home, not *Library*.
     - Give the icon-only Library button a label.
   - *Files:* the empty state in `client/src/pages/lab/Lab.tsx`, the route-to-tab map in `client/src/components/shell/tabs.ts`.

9. **Editor tabs: Look vs Film.**
   - *Problem:* the Film tab opens with *Load film · Pick a film stock from the shelf*, which is a second way to choose a look. *STEP 1/1* beside undo/redo reads like a tutorial step, but it is the edit history.
   - *Change:* keep choosing a stock in the Look tab and make the Film tab only grain, halation and push/pull. Show *STEP* only once there is history, or drop it.
   - *Files:* `client/src/pages/lab/Lab.tsx` (`DEV_TABS`, the Film panel), `client/src/pages/lab/develop/FilmShelf.tsx`.

10. **Camera labels.**
    - *Change:*
      - Add one-line hints the first time each mode is opened: Photo, Roll ("24 or 36 frames, see them after"), Reel.
      - Put short text labels under the three icon toggles.
      - Drop the 季節 suffix from *Seasonal* in English mode, and keep it when the language is Japanese.
    - *Files:* `client/src/pages/lab/Camera.tsx`, `client/src/pages/lab/SectionChips.tsx`, `client/src/pages/looks/Looks.tsx`.

11. **Website landing page.**
    - *Change:* keep the first screen as it is ("A film lab in your phone", drag to develop). Move the 20-app grid, the camera-log list and the 4-step film model to `/technical` and `/resources`, with one link to each.
    - *Files:* `client/src/pages/onboarding/DarkroomLanding.tsx`, `client/src/pages/onboarding/LandingSections.tsx`.

## Proposed first launch

```
Open app
  └─ Landing: live render + "Start developing"           (1 tap)
      └─ Pick your vibe: tap 3 frames                     (3 taps + Continue)
          └─ Try it on your photo (or a sample)           (1 tap)
              └─ Home: "Edit a photo" / "Shoot"
                  └─ Editor opens in your top look, strip = For you (6)
                      └─ Export opens on "Save photo"     (2 taps)
                          └─ Saved. "Use this look in CapCut / Resolve?"  → LUT
                             + account and plans, offered here, once
```

That is about **8 taps from install to a saved photo**, down from about 20. Every name a newcomer meets is a plain word: Home, Edit, Shoot, Library, Community, Me, Save photo.

## Words to translate or move out of the first-run path

These should stay in the app but appear only where someone is choosing them, each with a one-line explanation:

- **LUT, .cube, .3dl, 33³ / 65³, Rec.709:** export only. Define LUT once: "a file that carries this look into another editor".
- **S-Log3, Apple Log, D-Log M, DWG, camera log:** export, under *Camera log*.
- **Bodies, Print Lab, push/pull, halation, bleach bypass:** inside the editor's Film tab and Look Lab.
- **Roll, Reel, Merge:** the camera, each with a first-use hint.
- **Stock codes (N-500T, CP-07):** second to the plain name everywhere.

## What not to change

- **The live renders in onboarding and on the landing page.** They are the most convincing thing in the app.
- **"Start here · Edit your first photo" on Home.** It is the right front door. Points 1, 2 and 4 make what's behind it match.
- **The privacy wording.** It is short, true and repeated in the right places.
- **Library's empty state and Me.** Both are clear already.
