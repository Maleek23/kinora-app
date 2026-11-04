# Validating Kinora

Three checks answer "how do we know what's right and what's wrong?" without a colour lab.

| Check | Question it answers | Takes |
|---|---|---|
| 1. Round trip | Do Resolve, CapCut and the iPhone apply a Kinora LUT exactly as Kinora does? | ~30 min in Resolve the first time, 10-15 min per other app, 1 min to measure |
| 2. Film pairs | How close is a Kinora stock to real film? | half a day shooting, 1-2 weeks at the lab, 15 min to score |
| 3. Blind vote | Can people tell Kinora from film, and which do they prefer? | 2 min per round to set up, 2 min per voter; aim for 20-30+ voters |

ΔE00 (CIEDE2000) is the yardstick throughout: under 1 is invisible, 1-3 is visible only side by side, over 5 is clearly different.

## 1. Round trip

The kit (`Kinora-Validation-Kit.zip`, built outside the repo) holds a synthetic test chart rendered by the engine, Kinora LUTs baked from the current engine, and the expected result of every chart through every LUT.

- **Chart** (1920×1080, 16:9): 21-step grey ramp, 24 colour-checker patches, 12 skin tones from very light to very deep, 12 full and 12 soft hues, and three smooth gradients (neutral, shadows, sky) for banding. Delivered as 16-bit TIFF and PNG in Rec.709 Gamma 2.4, plus 8-bit PNG, and encoded as DaVinci Intermediate / DaVinci Wide Gamut and Apple Log for the log LUTs (plus the same DaVinci Intermediate chart labelled for the Color Managed test) (`client/src/lib/lab/logspaces.ts`).
- **LUTs**: K-1 Kinora Print, Teal & Orange and Pastel High-Key, each for Rec.709 (33-point, like the Cube export) and for both log inputs (65-point, like the Resolve export, `logexport.ts`).
- **Per-app steps**: Resolve (DaVinci YRGB, Rec.709 Gamma 2.4 timeline and output, tetrahedral interpolation, 16-bit TIFF, full data levels), CapCut desktop (LUT import at 100%, PNG still or high-bitrate H.264), iPhone (Kinora's photo export with texture bypassed, back over AirDrop with all photo data).

Build the kit data:

```sh
npx tsx scripts/validation/make-kit.ts --out <folder>
```

Measure a still (or a CapCut video, middle frame) that came back from an app:

```sh
npx tsx scripts/validate-roundtrip.ts resolve__k1__rec709.tif --kit <kit>/1-Round-trip-test
```

It finds the chart (letterbox and pillarbox bars, any size), lines it up on the patch edges, measures all 81 patches against the kit's `.cube` applied exactly (tetrahedral) and prints PASS when the mean ΔE00 is ≤ 1 and the worst patch ≤ 3. On a FAIL it names the likely cause: LUT missing or at partial strength, video vs full levels, gamma (including the exact 2.2 vs 2.4 gap), brightness, a cast on the greys, saturation, a hue rotation, clipping, or banding. Display P3 images (iPhone) are converted to sRGB first; everything else is measured as stored. The look and chart come from the file name (`<app>__<look>__<chart>`) or from `--look`/`--chart`; otherwise the closest combination is used.

Self-test (ffmpeg's `lut3d` from `ffmpeg-static` plays the editing app):

```sh
npx tsx scripts/validate-roundtrip.ts --selftest
```

| Case | Expected | Result |
|---|---|---|
| K-1, 16-bit TIFF, letterboxed in a 2000×1300 frame | pass | PASS, mean 0.01, max 0.03 |
| K-1, trilinear interpolation, 8-bit PNG | pass | PASS, mean 0.48, max 1.42 |
| Teal & Orange, look not named (auto-picked) | pass | PASS, mean 0.00, max 0.00 |
| K-1 on the DaVinci Intermediate chart | pass | PASS, mean 0.00, max 0.01 |
| K-1 as H.264 video (CapCut-style) | pass | PASS, mean 0.62, max 1.79 |
| K-1 as a Display P3 JPEG (iPhone-style) | pass | PASS, mean 0.67, max 2.87 |
| Result shown at Gamma 2.2 instead of 2.4 | fail | FAIL, mean 2.11, max 3.13: "gamma off by 1.09, exactly the gap between 2.2 and 2.4" |
| Full range squeezed to 16-235 | fail | FAIL, mean 2.60: "video-levels vs full-range mix-up" |
| No LUT applied | fail | FAIL, mean 9.62: "the LUT doesn't seem to be applied" |
| Posterised to 6 bits | fail | FAIL, mean 1.08: "banding in the neutral gradient" |
| Color Managed: K-1 DWG LUT, then Resolve's DWG → Rec.709 Gamma 2.4 output (DRT None) | pass | PASS, mean 0.01, max 0.25 |
| Color Managed: Teal & Orange, trilinear, 8-bit PNG | pass | PASS, mean 0.54, max 1.56 |
| Color Managed: Output DRT left on (approximate DaVinci tone mapping) | fail | FAIL, mean 1.78: "tone mapping is on" |
| Color Managed: Simple (Rec.709-output) LUT used inside RCM | fail | FAIL, mean 18.90: "converted twice" |
| DWG LUT in a DaVinci YRGB project | fail | FAIL, mean 19.85: "not colour managed" |
| Color Managed: chart left tagged Rec.709 Gamma 2.4 | fail | FAIL, mean 23.67: "converted before the LUT" |

**Resolve Color Managed (DWG) test.** The `dwg-managed` chart and `Kinora_<look>__dwg-managed.cube` check the Color Managed export (see LAB.md, "Resolve colour management"). Set up the project with DaVinci YRGB Color Managed, a DaVinci WG/Intermediate timeline, Rec.709 Gamma 2.4 output and Input/Output DRT None, and set the chart's Input Color Space to DaVinci WG/Intermediate. The expected picture is the cube followed by Resolve's output transform. In the self-test, ffmpeg plays the node and code plays Resolve's colour management. On a FAIL the script simulates the common mistakes and names the closest match. The tone-mapping case uses an approximation of the DaVinci DRT, which isn't published.

The kit's `ABOUT-THE-LUTS.txt` also reports how closely each `.cube` follows the engine itself. Rec.709 cubes: mean ≤ 0.05, worst ≤ 0.4. Log cubes: mean 0.1-0.5, but 100%-saturated Rec.709 primaries (pure green and blue) sit on the edge of the gamut in log, where the look changes faster than a 65-point grid can follow (worst 17.9 ΔE00 for Teal & Orange on pure green through DaVinci Intermediate).

## 2. Film pairs

Shoot one roll (Portra 400 and/or CineStill 800T) side by side with the iPhone (JPEG, 1x with a 28/35mm lens) or the DJI Osmo Action 5 Pro (Normal colour, narrowest field of view): same spot, same moment, a 24-square colour chart as the first frame in every new light. Ask the lab for normal C-41 development, highest-resolution TIFF scans, flat/neutral scans if offered, and the scanner model. The full guide and a one-page checklist are in the kit.

File names: `<stock>_<scene>_<frame>_<source>.<ext>`, e.g. `portra400_S03_F02_film.tif` + `portra400_S03_F02_phone.jpg`. Chart frames use the frame name `chart` and are cropped to the 24 squares.

```sh
npx tsx scripts/score-film-pairs.ts <folder of pairs> [--look film-p400]
```

For each pair it renders the phone shot through the stock's Kinora look the way the Lab does (JPEG/HEIC get 50% "Undo phone processing"), matches exposure, aligns the scan with `alignPair` and masks changed areas with `dropChangedAreas` (both from `client/src/lib/lab/pairs.ts`), then reports ΔE00 per chart square or over the matching part of the scene, plus a look-level comparison: black and white points, contrast, saturation and the colour of shadows and highlights, in plain words. It also fits one LUT across all scene pairs with `fitPairsRobust`, the same learner as the Lab's "Match from before/after shots", and compares that fit with the stock. Outputs go to `<folder>/kinora-score/`: `scores.csv`, phone | Kinora | film sheets, and same-crop Kinora/film images for the blind vote.

Stock mapping: `portra400` → P-400 Portrait, `cinestill800t` → N-500T Night Cine (the same Vision3 500T emulsion; CineStill removes the rem-jet and is scanned, not printed, and its red halation is texture, which this check ignores).

On synthetic pairs (a phone image and the same look re-rendered, shifted, cropped and +0.3 to +0.5 stops), the scorer recovered the exposure within 0.03 stops, matched a rotated chart at mean ΔE00 0.3, and scored a scene at mean 1.7. A deliberately different stock scored 7.4, with its differences named.

## 3. Blind vote

A claude.ai artifact: https://claude.ai/artifact/H1eViSsPdEviTR9CsQvfSd

- **Owner** (editors): add rounds with two uploaded pictures. A round is either "Which one is real film?" (mark which picture is the film) or "Which do you prefer?", optionally followed by "What feels off?" (chips: skin, highlights, colour, grain, too strong, looks digital, plus a comment). Rounds can be hidden or deleted.
- **Voters**: one round at a time, A and B in a random order per voter, no labels, a progress bar, one vote per round. Phone-first.
- **Results**: % who spotted the film with an exact two-sided binomial test against 50%, the preference split, position bias (share who picked A), and the "what feels off" counts and comments, all live.
- **Storage**: rounds are readable by everyone the page is shared with. Which picture is the film, and the owner's notes, sit under `keys/` (editors only). Each voter writes only their own `votes/<id>` document, and only the owner reads all votes.
- **Limits**: voters must be signed in to claude.ai and have the page shared with them at a level that can use it (not view-only); public-link visitors can look but not vote.
- **Seed**: two preference rounds from Tears of Steel (© Blender Foundation, mango.blender.org, CC BY 3.0, credited on the page), recoloured with Kinora. No other creators' media.
