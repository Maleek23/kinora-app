# Kinora: brag plan

**Input:** Website (the built web bundle, served locally; no source code). Hash-router React app.
**Format:** vertical 1080×1920, 30 fps, 20.0 s (600 frames). **Tone:** `polished` with a slightly cinematic, analog-film feel.

## What it is
- **One sentence:** Kinora is a film lab in your phone: it develops iPhone and camera RAW through a modeled film negative and print, then hands the same look to CapCut or Resolve as a LUT.
- **For:** iPhone RAW, DJI and DNG shooters who edit video in CapCut or Resolve and want their photos and clips to share one film look.
- **What sets it apart:** it's built like a camera, not a filter app. You pick looks on a rotating dial, set grain by ISO on a click wheel, read values off LCD displays, and export the look you made as a `.cube` LUT.
- **Most impressive claim (app copy):** "154 looks, from classic film to seasonal ones." / "Make a look once. Use it everywhere."
- **Visual hook:** a RAW frame wiped into its developed version (the landing page's own before/after compare: "RAW, STRAIGHT" → "E-100 VIVID") under the headline "A film lab in your phone."
- **Real UI shown:** Shoot (live viewfinder + look dial), Develop (look thumbnails, FILM tab grain/halation wheels with LCD readouts), Export sheet (LCD "READY FOR CAPCUT" → knob to "READY FOR RESOLVE").
- **Share caption:** see `share-copy.txt`.

## Angle
**Built like a camera, not a filter.** Kinora is shown as a physical instrument. Every beat is a real control clicking into place on the music: the look dial, the ISO wheel, the export knob. Each click changes the photo.

- **Hook:** RAW → E-100 VIVID wipe under "A film lab in your phone."
- **Highlights:** (1) Shoot: the look dial clicking through looks on a live viewfinder. (2) Develop: one tap to Golden Hour, then grain and halation dialed in on click wheels. (3) Export: the same look as a LUT, with the knob turned from CapCut to Resolve.
- **Punchline:** "Make a look once. Use it everywhere." → KINORA / "Try it free on the web" / kinorafilm.com

## Visual identity (from the build's CSS)
- Safelight Instrument tokens: accent `--si-accent #ff9a3c`, glow `rgba(255,154,60,.42)`, ink `--si-ink-0 #0a0a0b` / `--si-ink-1 #121214`, text `--si-on-ink #f5f4f1`, mute `--kn-dark-mute #a9a8a1`, LCD `--si-lcd #d4d0c4` / `--si-lcd-ink #1a1814`, knurl `#3a3c40 → #151618`.
- Type: `--si-font-ui` Inter (headlines 300, body 400), `--si-font-eng` Barlow Condensed 600 (tracked uppercase labels). The 7-segment LCD digits use the app's own segment polygons.
- Analog finish: animated film grain (seeded per frame), a slight gate weave, a vignette, amber light-leak blooms on the cuts, and the app's corner-bracket framing.
- Fonts are served from local copies (system Inter and JetBrains Mono, plus local Barlow Condensed TTFs). Google Fonts requests from the build were intercepted, and every external request was blocked during capture.

## Material and data handling
- All app screens are real captures of the running build (Playwright, dark theme). CSS transitions (dial rotation, sheet slide, knob turn) were paused through the Web Animations API and stepped at 30 fps, so the motion is the app's own.
- The Shoot viewfinder needs a camera. It was fed the app's own sample `media/landing/raw-tallinn-before` (an aerial city photo with no people) through a canvas stream. The look is applied live by the app.
- Develop uses the app's own sample `media/landing/raw-drone-before` (a castle on a forested hill), imported through the real file input.
- Hook images: the landing hero pair `hero-raw-before/after` (CC0 RAW of a lake, labels as on the landing page).
- Avoided: portrait sample/stock photos of real people, the Tears of Steel frames (actors), the "note from the founder", prices and plan names. No personal data appears. The app's "Saving isn't available in this view" sandbox notice was not used.
- All copy on screen is verbatim app copy.

## Music
- 100 BPM (beat = 0.6 s = 18 frames exactly; bar = 2.4 s). Key of C major / A minor. Warm, tape-wobbled electric piano, soft sub bass, brushed kit, and vinyl hiss.
- Chords per bar: Am9 | Fmaj7 | Cmaj9 | G6 | Am9 | Fmaj7 | Dm9 | Gsus4 → final Cmaj9 at 19.2 s (bar 9 downbeat), ringing out to 20.0 s.
- Drums enter at 3.6 s (Shoot) and stop at the final hit.
- SFX are tuned and filtered into the mix: soft mechanical dial clicks on each look change (on beats), a 16th-note ticker for the ISO/halation wheel steps, a filtered-noise swell into each cut, and a low knob "clunk" for the export target.

## Storyboard (cuts on beats)
| # | Scene | Time | Beats | On screen | Copy (verbatim app copy) |
|---|---|---|---|---|---|
| 1 | Hook | 0.0–3.6 s | 1–6 | Landing compare card, RAW lake; the divider sweeps and reveals E-100 VIVID (0.2–2.2 s), then settles. LCD chip "FR 01". | Kicker: "FOR IPHONE RAW, DJI AND DNG SHOOTERS". Headline: "A film lab in your phone." Credit: "DNG · GOOGLE PIXEL 8 PRO" |
| 2 | Shoot | 3.6–8.4 s | 7–14 | Phone rises with the Shoot camera (live viewfinder, K-1). The dial clicks on beats at 4.8 / 5.4 / 6.0 / 6.6 / 7.2 s: N-250D → N-500T → M-400 → Maple → Golden Hour. | "Shoot it like film." / "154 looks, from classic film to seasonal ones." |
| 3 | Develop | 8.4–13.8 s | 15–23 | Editor with the castle photo (K-1). Tap Golden Hour at 9.0 s. FILM tab at 10.2 s. ISO wheel steps on 16ths (10.8–11.55 s), halation steps (12.0–12.6 s). Slow push-in. | "Develop it like film." / "Dial in grain and halation, then export." |
| 4 | Export | 13.8–17.4 s | 24–29 | The Export sheet slides up: LCD "READY FOR CAPCUT". At 15.6 s the knob turns to RESOLVE and the LCD reads "READY FOR RESOLVE". | "Make a look once. Use it everywhere." / "LUTs for CapCut and Resolve" |
| 5 | Outro | 17.4–20.0 s | 30–33 + tail | KINORA wordmark, amber "Try it free on the web" button, kinorafilm.com. Final chord at 19.2 s. | "Try it free on the web" · kinorafilm.com |

Transitions: stagger, not crossfade. The old scene fades out over 0.3 s into black with an amber light-leak bloom peaking on the cut, then the new scene fades in over 0.3 s. Readable text stays settled for at least 0.3 s per word.

## Vertical safe zone
All readable text sits between y 250 and y 1536 and clear of the right 140 px of the lower half. The phone is centred (x ≈ 220–860). Its lower edge (the app's own bottom bar) may run under the platform caption area; that is UI texture, not copy.

## Deliverables
`brag.mp4` (poster baked in as frame 0), `brag.jpg`, `share-copy.txt`, `brag-plan.md`. Intermediates are in `work/`.
