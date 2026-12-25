# Kinora Develop

Develop (`/lab`, alias `/develop`) is Kinora's mobile-first photo and video editor: develop shots through film looks on any device, check how they read on other screens, and take the look into any editing app. Kinora's four places are **Shoot** (the camera, `/lab?camera=1`, alias `/shoot`), **Develop** (this editor), **Look Lab** (`/studio`, alias `/look-lab`: match a look from reference stills, a clip or before/after shots) and **Home**. "LUT" only appears where a look leaves Kinora: exports and the LUT tools.

<table>
  <tr>
    <td width="33%"><img src="images/lab-phone.png" alt="Kinora Develop on a phone with grain and halation" width="100%" /></td>
    <td width="33%"><img src="images/lab-phone-export.png" alt="Kinora Develop export sheet listing formats and the apps that use them" width="100%" /></td>
  </tr>
</table>
<img src="images/lab-desktop-device.png" alt="Kinora Develop on desktop simulating an Android phone in Vivid mode" width="100%" />

## What it does

| Area | Details |
|---|---|
| Gallery | Photos are stored on the device (IndexedDB) next to their edit settings. Edits never touch the original. Grouped by Today / This week / Earlier. |
| Looks | Eight built-in looks plus your own `.cube` import, each with a strength slider. |
| Tone | Exposure (with a highlight shoulder), contrast, highlights, shadows. |
| Color | Temperature, tint, saturation. |
| Texture | Grain (size-aware, strongest in midtones) and halation (red-orange bloom around highlights). |
| Crop | Original, 1:1, 4:5, 9:16, 16:9, 2.39:1. |
| Device preview | Simulates how the same file reads on an iPhone, an Android phone in Vivid mode, a budget LCD phone, a MacBook, a cheap Windows laptop, a TV in a dim room, Night Shift and a matte print. Preview only; exports are never altered. |
| Compare | Press and hold the photo to see the original. |
| Undo / redo | 50 steps. A slider drag counts as one step. |

## Export: one look, every app

All color settings (tone, color, look) are baked into one 3D LUT, so the preview, the files and every app that loads them show the same transform.

| Export | Apps |
|---|---|
| `.cube` (33) | DaVinci Resolve, Premiere Pro, After Effects, Final Cut Pro, CapCut, LumaFusion, VN, Photoshop (Color Lookup), Affinity, OBS |
| `.cube` (65) | Resolve and Premiere finishing |
| `.3dl` | Nuke, Flame, Lustre, Baselight |
| HALD CLUT `.png` | darktable, RawTherapee, GIMP / G'MIC, ImageMagick, Affinity |
| JPEG | Social and messaging. Includes grain, halation, vignette, softness and crop. On phones it opens the share sheet. |
| Finished video | Reels, TikTok, Shorts. Graded with texture, crop and audio. See "Video export" below. |

LUTs carry color only; texture and crop are spatial and can't live in a LUT. Lightroom can't load LUT files, so use the JPEG export or Photoshop's Color Lookup there.

## Video export

Where the browser has WebCodecs (Chrome, Edge, Safari 16.4+), export is **frame-accurate**
(`client/src/lib/lab/video.ts`, using [Mediabunny](https://mediabunny.dev), MPL-2.0, for demuxing and muxing):

- Every source frame is decoded, drawn through the same `LabRenderer` (LUT, grain re-seeded per
  frame, halation, vignette, softness, crop) and re-encoded. The output keeps the source's frame
  count, frame rate and timestamps.
- **H.264 in MP4** when the browser can encode it (plays in iPhone Photos, Instagram, TikTok),
  otherwise **VP9 in WebM**. Bitrate scales with resolution (~12 Mbps at 1080p).
- Kinora converts RGB to YUV itself with the **BT.709** matrix (limited range) and tags the stream
  BT.709, so players decode the colours the way they were graded.
- Audio is copied when the container accepts it, otherwise re-encoded (AAC for MP4, Opus for WebM).
  If the browser can't encode audio, the video is saved silent and the export says so.
- **HDR clips** (HLG or PQ transfer, or BT.2020 primaries; iPhone records HLG/Dolby Vision by
  default) are detected from the file's colour tags. The browser tone-maps them to SDR before
  WebGL sees them, so the editor and the export show a notice. Proper HLG decoding (raw 10-bit
  planes into the shader) is not implemented yet.

Without WebCodecs, export falls back to playing the clip in real time and recording the canvas
with MediaRecorder; slow devices can drop frames on that path, and the file extension follows the
container the browser actually produced.

## How it's built

- `client/src/lib/lab/pipeline.ts`: the color transform, looks, device profiles and the `.cube` / `.3dl` / HALD writers.
- `client/src/lib/lab/renderer.ts`: WebGL2. The LUT is uploaded as a half-float 3D texture; halation, grain and device emulation run in the fragment shader. The same renderer produces the full-resolution JPEG.
- `client/src/lib/lab/gallery.ts`: IndexedDB storage for originals and settings.
- `client/src/pages/lab/Lab.tsx`: the UI. Bottom tab bar and sheets on phones, side panel on desktop, safe-area aware, installable through the existing web manifest.

Everything runs in the browser. No account, upload or server round-trip is needed to edit or export.

## Device preview is an approximation

Each profile models typical differences (gamma, black level, peak white, saturation and white point) rather than measuring a specific display. Use it to catch looks that fall apart on common screens, not as a calibrated soft-proof.

## Product direction

Research notes on Chromagraph Camera (Oct 2026), which shaped Develop's UI patterns:

- Sources: [App Store listing](https://apps.apple.com/us/app/chromagraph-camera/id6803329435), [Chromatic Applications](https://chromaticapplications.com/chromagraph/chromagraph), [AppleInsider](https://appleinsider.com/articles/26/10/28/rian-johnsons-chromagraph-camera-app-brings-his-cinematic-style-to-your-iphone-photos).
- Patterns we adopted: a dark, photo-first editor; bottom tool tabs (Looks / Grade / Texture / Crop); grain and halation as first-class texture controls; a non-destructive gallery grouped by date.
- Where Kinora differs: users make their own looks instead of one fixed look; the looks export to every editing app; a device preview shows how a look holds up across screens.
- Gaps users have raised with Chromagraph that are worth covering here: output sharpening for RAW sources, and editing that's easier to learn.

Next steps worth considering:

1. RAW (DNG) decoding in the browser, then output sharpening.
2. Save looks to the account so they sync between phone and desktop.
3. Live camera with the look applied in the viewfinder (native wrapper, e.g. Capacitor).
4. Send a look straight to Resolve through the existing Resolve bridge.


## Grade → Film → Texture

Develop's **Grade** tab is a colourist's grade around the film stock (see `client/src/lib/lab/grade.ts`):

- **Before the film (scene-referred, on DaVinci Intermediate log codes):** Lift / Gamma / Gain wheels that drive a standard ASC CDL (offset / power / slope per channel + saturation; exact values under *Exact values*), log contrast around a pivot (default mid grey), whites, blacks, and six-vector HSL (red, yellow, green, cyan, blue, magenta × hue / saturation / luminance) with an optional *Protect skin*.
- **After the film (display-referred):** vibrance, fade (blacks toward grey, white stays), split tone (shadow and highlight hue/amount, balance) and curves (RGB master + per channel, Hue vs Sat, Hue vs Hue).
- The earlier Tone and Color sliders (exposure, temperature/tint, contrast, highlights/shadows, roll-off, saturation, skin, film white balance) moved into the Grade tab unchanged.
- Everything colour bakes into the same 3D LUT: the preview, photo/video export, every LUT export (including the camera-log LUTs for Resolve) and `.kinora` look files (stored under `grade`) all carry the grade. A grade at its defaults is skipped, so older edits render exactly as before.

## Adaptive skin

The **Skin** section of the Grade tab keeps faces believable under any look (see `client/src/lib/lab/skin.ts` and `skincore.ts`). Classical colour science only: no models, no downloads.

- **Skin line, Hue range, Warmth (colour, in the LUT).** Colours near the vectorscope skin line (the I-axis, OkLab hue ≈ 55°) are pulled toward it and over-saturated skin is capped. The pull is weighted by hue, chroma and lightness, so greys, skies and foliage don't move. Warmth leans the target rosier or more golden. Because it is a pure colour transform it is part of every LUT: `.cube`, `.3dl`, HALD, the camera-log LUTs for Resolve and the iPhone live view.
- **Protect (per image, in the renderer).** A skin mask is read from the source *before* the look (the photo rendered neutral with the user's exposure and white balance): an OkLab hue / chroma-to-lightness / lightness model, feathered by a blurred copy and gated per pixel so it never spills onto eyes, hair or background. Inside the mask the look keeps its lightness and part of the source skin colour comes back (never more than 1.5× the look's own colourfulness, so muted and black-and-white looks stay muted). It runs in the WebGL pass, so it works live in Develop, on video playback, in photo and video export and in before/after exports. *Show skin mask* overlays the mask in Develop only.
- **Deep skin detail (per image, in the renderer, same mask).** Many contrasty looks have their toe where deep skin lives, so they darken deep skin far more than fair skin (on the 18-face test set, deep skin fell to 0.59–0.75× its neutral lightness under 13 looks while fair skin stayed at 0.78–0.93×). Inside the mask, skin darker than a typically lit face (source OkLab L below 0.62, fully below 0.38) has its lightness pulled toward the look's own lightness ratio on lit skin (measured from the look and source LUTs at L 0.58–0.74, capped at 1 so skin never ends up brighter than the source), by the slider amount. Hue and colourfulness stay as the look made them; blacks, hair, clothes and backgrounds keep the look's full contrast. Looks that crushed deep skin bring a default (0.7; 0.6 for Bleach Bypass and Gritty Street, 0.5 for Lith Print), which lifts the deep/fair lightness parity from about 0.78–0.86 to 0.88–0.94. Dark-lit fair skin is lifted the same way (the mask can't tell a deep face from a face in shadow).
- **Auto balance (per shot).** The detected skin's average hue after the look is measured on a small copy of the photo, or on five frames across a clip pooled into one value (no per-frame flicker), and turned toward the skin line by the chosen strength, inside the mask only.
- **What a LUT can carry:** only the skin line. A LUT maps colours, not places, so Protect, Deep skin detail and Auto balance (which depend on where the faces are) can't be baked into `.cube` files; the grading app needs its own qualifier/mask for that.
- Cross Process, Day for Night, Music Video Neon, Neon Night and Infrared Glow bring a modest Protect (35–40%) by default; their look elsewhere is unchanged.
- `.kinora` files store `skinProtect`, `skinDeep`, `skinLine`, `skinRange`, `skinWarmth` and `skinAuto` by name; older files open with all of them off. The measured per-shot balance is never saved with a look.

## Print Lab

The **Print** section of the Grade tab (Develop → Grade, between Colour and Skin) lets any film look run **any camera negative through any print**, then process it the way a film lab would. It lives in the film simulator (`client/src/lib/lab/filmsim/sim.ts`: `resolveChain`, `developed`, `buildChain`) and in `pipeline.ts` (`PRINT_LAB_KEYS`, `printLabState`). Unset, every look renders exactly as before: the simulator's cache keys and maths are untouched when no Print Lab option is set (verified byte-identical for every look's 17³ film LUT, 33³ `.cube` and Resolve log LUTs).

**Pairs.** Every colour negative in the data (12 cinema, 14 photo) can go through any colour print: standard projection print, premium projection print, soft projection print, portrait colour paper, archival colour paper, or a lab scan (no print). B&W negatives go through the B&W print film only; a colour negative never goes onto the B&W print (the pair is corrected, never thrown). Slide and instant looks stay slides unless a negative is picked. Swapping the negative or print drops the look's own display finish (it was tuned for the look's pair); process options keep it.

**Printer-light balancing.** For every pair the printer lamp is solved so the negative's grey card, as processed, lands on the print's aim exposure (upstream `compute_printer_light`). Mid grey therefore prints at aim for any negative, print and process; what changes is contrast and colour away from grey. The print exposure follows the usual structure: per print layer, `E = Σλ lamp(λ) · 10^(−D_neg(λ)) · S_print(λ) · Δλ` (negative dye densities plus base, print spectral sensitivity), scaled by the timing (printer lights and points), plus any print pre-flash exposure, then through the print's characteristic curve. The film white-balance option follows the chosen negative (tungsten or daylight).

**Development: push +1/+2, pull −1.** Pushing means the film was rated faster (the camera gave it 1 or 2 stops less light) and developed longer; pulling the opposite. Development changes the negative itself, not just exposure:
- *Gamma* (density formed above base) grows with development time. We use Kodak's ECN-2 push/pull developer times (150 s pull 1, 180 s normal, 220 s push 1, 280 s push 2) with first-order growth `γ(t) = γ∞ (1 − e^(−t/τ))`, τ = 180 s, normalised to normal: ×0.89, ×1.12, ×1.25.
- *Toe speed:* a push gains about 2/3 stop in the toe per stop (0.2 log E), a pull gives back 1/2 stop (0.15 log E). The net effect of rating faster is thinner shadows.
- *Fog:* a push adds 0.03 density per stop above base.
- The print is re-timed on the processed grey card, so the overall brightness holds while shadows thin and contrast rises (push), or shadows open and contrast falls (pull). The model is an approximation of published behaviour, not a per-stock measurement. Print push/pull (developing the print differently) is not offered; it would be a separate, simpler print-contrast control.

**Bleach bypass (silver retention) on the print.** A normal print is bleached and fixed, so only dye remains. Skipping the bleach (or partly skipping it) leaves developed metallic silver next to the dye. Silver is spectrally neutral and forms where dye forms, so we add a neutral density in proportion to the print's mean layer density: `D_silver = 0.4 · amount · mean(D_print)` at full strength. Dense areas get denser (deeper blacks, more contrast), and a grey veil lowers saturation, most in the shadows. The print is re-timed (a bisection on print exposure) so mid grey still projects at the same luminance. Only for colour prints; B&W prints are silver already, and a lab scan has no print.

**Pre-flash.** A short, uniform, neutral exposure given to the stock before (or after) the picture, before development. It is added to the exposure, so it acts through the stock's own toe rather than lifting finished RGB:
- *Negative:* up to 10% of the grey card's exposure at 100%. Shadows, which have little exposure of their own, gain density, so the print's shadows lift and soften; mid grey and highlights barely change.
- *Print:* up to 5% of the print's grey card exposure at 100%. On a print, the least exposed areas are the scene highlights, so print flashing veils the brightest whites and calms their contrast, not the shadows. The timing supplies the rest of the grey card's exposure.

**Print density and printer lights.** Printer points as a timer sets them: one point is 1/12 stop of printer light (≈0.025 log E), scale `2^(points/12)`. *Print density* moves all three lamps (+ = more light = a darker print). *Red / Green / Blue light* trims move one lamp each: more red light prints more cyan, more green more magenta, more blue more yellow. The simulator's grey balance (which pulls each grey toward neutral) is measured with the trims left out, so a trim stays a visible cast, as it would on a real print.

**Exports and files.** Everything in Print Lab is colour, so it is in the preview, photo and video export, every `.cube` / `.3dl` / HALD export and the camera-log LUTs for Resolve (including the Rec.709 camera route used for DJI). `.kinora` files store the settings by name (`printNeg`, `printStock`, `push`, `bleach`, `flashNeg`, `flashPrint`, `printDensity`, `printR/G/B`); older files open with none set, and a file naming a stock this Kinora doesn't have falls back to the look's own with a warning. Picking another look clears the overrides (each look starts from its own print).

**Speed.** A Print Lab change rebuilds the simulator chain and its 33³ log-domain LUT once, then the look LUT (≈0.4 s in total on a laptop; ≈0.5 s for a lab scan, which refits its inversion). Results are cached by settings, and Develop waits until a slider has rested for 180 ms before rebuilding, so drags stay smooth.

**Cine-print recipes.** Four styles in the Cinema family are built from Print Lab (their negative, print and process show up, editable, in the Print section): *Sunlit Release Print* (daylight negative, standard release print printed 4 points light), *Window Light Cine* (daylight negative pulled one stop on the soft print), *Faded Summer Print* (pulled, pre-flashed negative, lightly flashed print) and *Tungsten Night Print* (fast tungsten negative pushed one stop on the premium print). Each adds a light grade, texture and a skin-line setting so deep and fair skin both stay natural.

**Cine Print family.** Nineteen pure Print Lab recipes (no grade), `CP-01` to `CP-19` in `styles.ts` (`CINE_PRINT`): day, night, fine-grain and 1970s cinema negatives each on the standard, premium and soft projection print, plus push +1, pull −1, push +2, bleach bypass 50% and 100%, a flashed print and a flashed negative (with 1980s and tungsten negatives). Each has its own printer-light timing (density ±3 points, warm/cool ±2 points on red and blue, green/magenta ±2 on green). The timing is what keeps them apart: with the printer lights balanced on grey, two negatives on the same print differ by under 1 ΔE00 on average over the style test photos, a print change by about 1, and push, pull, 50% bleach or flashing by 0.4–1.8; a 2-point colour or 3-point density change in the timing moves it by 5–6.5. The set was chosen so every pair, with the four cine-print styles and Neon Drugstore added (CP-20 to CP-24 in the pack), is at least 4 ΔE00 apart. Picking one opens Develop with the Print section set to it.

**LUT packs.** `npm run packs -- resolve|cineprint|all --out <dir>` (`scripts/packs/make-packs.ts`) bakes the Resolve pack (13 film looks × Blackmagic Film Gen 5, DaVinci Intermediate, S-Log3, LogC3, DWG Color Managed), the DJI Osmo Action 5 Pro pack (after DJI's D-Log M LUT, Simple and Color Managed) and the Kinora Cine Print pack (24 looks × Rec.709 video, Apple Log, DJI after DJI's LUT, DaVinci Intermediate Simple, DWG Color Managed; 65- and 33-point; READ ME, contact sheet) with the app's own export functions, checks every .cube against the engine, measures the Cine Print looks' pairwise ΔE00 (`--testset <dir>` for your own photos) and writes the READ MEs from those numbers. Re-run after any engine change.

## Camera log inputs

The log LUT export (and the log decode used everywhere else) supports DaVinci Intermediate / DWG, Blackmagic Film Gen 5, Sony S-Log3 / S-Gamut3.Cine, ARRI LogC3 and LogC4, Panasonic V-Log, RED Log3G10, Canon Log 3 and **Canon Log 2** (v1.2) / Cinema Gamut, **Fujifilm F-Log and F-Log2** / F-Gamut, **Nikon N-Log** / N-Gamut, Apple Log, and Rec.709 camera video (DJI and others via the maker's own LUT). The new curves and gamuts use the manufacturers' published constants and were checked against colour-science 0.4.7 (encodings agree to < 1e-7 at 0, 0.1%, 1%, 18%, 90%, 4× and 16× grey; gamut matrices identical). **Apple Log 2** is not included: Apple's description of its curve and wider gamut is not published in a form we could verify, so we don't guess it.

## Resolve colour management

Kinora's camera-log LUTs (`logexport.ts`) come in two kinds, chosen in Develop → Export and in a look's menu on the Looks page:

- **Simple project (DaVinci YRGB)**: camera log in, Rec.709 Gamma 2.4 out. Resolve's default, non-managed project with a Rec.709 Gamma 2.4 timeline and output. This is what every earlier export produces, unchanged byte for byte.
- **Color managed (DWG)**: DaVinci Wide Gamut / Intermediate in, DaVinci Wide Gamut / Intermediate out (`bakeLogLut(…, "dwg")`, file `<look>_dwg_color_managed_<size>.cube`). For DaVinci YRGB Color Managed with a DWG/Intermediate timeline, the way Filmbox-style plugins sit inside Resolve's colour management. Resolve's input transform converts each camera, so one LUT fits every clip.

**The chain.** DWG/Intermediate → Kinora film look (exactly as the Simple LUT) → display Rec.709 Gamma 2.4 → inverse of Resolve's output transform → DWG/Intermediate. With Output DRT (tone mapping) None and no gamut mapping, Resolve's output is DaVinci Intermediate decode → DWG→Rec.709 matrix → Gamma 2.4 encode. Both spaces use D65, so Bradford/CAT02 adaptation is the identity. The inverse (`rec709g24ToDwgIntermediate` in `logspaces.ts`) is Gamma 2.4 decode → Rec.709→DWG matrix → DaVinci Intermediate encode, and `dwgIntermediateToRec709g24` is Resolve's forward transform. They agree to 1e-12. DWG primaries (0.8, 0.313 / 0.1682, 0.9877 / 0.079, −0.1155), the DWG→XYZ matrix and the DaVinci Intermediate constants match Blackmagic's DWG/Intermediate white paper and colour-science 0.4.7. DWG→Rec.709 = [[1.89861, −0.79218, −0.10644], [−0.16895, 1.48898, −0.32003], [−0.12154, −0.31568, 1.43722]]. Rec.709 sits inside DWG, so outputs stay in 0…0.514 (white).

**SDR only.** The look is display-referred: white is Rec.709 100 nits, and the round trip is exact up to there. There is no HDR variant, because nothing in the look carries meaningful values above display white. For HDR delivery, grade with Resolve's own tools.

**Camera → DWG variants.** In Color managed mode the footage list also offers each camera space with DWG out, for clips whose Input Color Space is set to DaVinci WG/Intermediate so that Resolve leaves them untouched. The use case is DJI D-Log M. Resolve has no trustworthy D-Log M input transform (its DJI D-Log preset is a different profile), so the route is: clip input DaVinci WG/Intermediate → DJI's D-Log M→Rec.709 LUT → Kinora "Rec.709 camera video → DWG" LUT. It gives the same picture as the Simple DJI route.

**Resolve settings (Resolve 18–21 names).** Project Settings → Color Management: Color science *DaVinci YRGB Color Managed*; Automatic color management *off*; Color processing mode *Custom*; Input color space per camera, or per clip via Media Pool → Input Color Space; Timeline color space *DaVinci WG/Intermediate*; Output color space *Rec.709 Gamma 2.4*; Input DRT *None*; Output DRT *None* (called output tone mapping in older versions); gamut mapping / limit output gamut *off*. Timeline working luminance doesn't matter with the DRT off.

**Validation.** The kit adds a `dwg-managed` chart (the DaVinci Intermediate chart, labelled for this test) and `Kinora_<look>__dwg-managed.cube`. `expected/` shows the result after Resolve's output transform. `validate-roundtrip.ts` compares the export with cube + simulated output transform. On a failure it simulates the usual mistakes patch by patch and names the closest: tone mapping left on, a Simple LUT inside colour management (double transform), a DWG LUT in a non-managed project, or the chart's Input Color Space left at Rec.709. Tone mapping is an approximation, because the DaVinci DRT isn't published. It is modelled as a hue-preserving shoulder above 18% grey that maps 1000 nits to white, which puts 100-nit white near 61 nits. Self-test, with ffmpeg lut3d standing in for the node and code for Resolve's output:

| Case | Expected | Mean ΔE00 | Max |
|---|---|---|---|
| K-1 DWG LUT → Resolve output (DRT None), 16-bit TIFF | pass | 0.01 | 0.25 |
| Teal & Orange, trilinear, 8-bit PNG | pass | 0.54 | 1.56 |
| Tone mapping left on (approximate DaVinci DRT) | fail, "tone mapping is on" | 1.78 | 6.96 |
| Simple (Rec.709-output) LUT inside RCM | fail, "converted twice" | 18.90 | 35.67 |
| DWG LUT in a DaVinci YRGB project | fail, "not colour managed" | 19.85 | 32.07 |
| Chart left tagged Rec.709 Gamma 2.4 | fail, "converted before the LUT" | 23.67 | 35.71 |

Cube faithfulness through Resolve's output matches the Simple log cubes (K-1 mean 0.26 ΔE00). The Resolve and DJI packs gain "DWG Color Managed" folders derived node for node from their Simple cubes, which agree to within 0.005 of a Rec.709 code value after the output transform (only in the deepest blacks, from the 6-decimal `.cube` format).

## Physical effects

Light leaks, edge burns, halation, grain, layer interaction and diffusion filters are simulated at the stage where they happen to real film, and the rest of the chain produces the look. Nothing is painted on top: every effect is exposure (or a development change) added before the film's characteristic curves, and the look (the stock's negative curves, printer balance and print, i.e. the baked 3D LUT) turns it into colour. The same settings therefore look different on every photo and every stock. Code: `client/src/lib/lab/renderer.ts` (shader and constants), `texture.ts` (settings), `pipeline.ts` (`bakeHeadLut`). Equations follow the published structure of physically based film simulators (scatter and multi-bounce halation, binomial grain, DIR inhibition, diffusion-filter PSF mixing, as summarised at spektrafilm.114c.de/technical); the implementation and constants are our own.

**Where it sits in the pipeline.** The look is a precomputed 3D LUT applied after the linear (source-light) stage. Exposure effects are added in that linear stage, before the LUT lookup, which is the same as adding exposure before the negative's curve: the LUT contains the curve. One limit: the regular LUT's input stops at source white. Light-leak exposure can be many stops above white, so while a leak is on Kinora also bakes a *headroom LUT* (same transform, log2 shaper over 2^-10..2^8 of source white, 33³) and uses it wherever a pixel's exposure passes white (`bakeHeadLut`, `needsHeadLut`). That is where the stock's shoulder decides the colour of a burn's core. Without a leak nothing extra is baked and nothing changes.

**Light leaks and edge burns (exposure on the negative).**
- *Layers.* Stray light reaching the film from the base side meets the red-sensitive layer first, then the green; the blue layer sits behind the yellow filter, which absorbs most of the blue light that would expose it. Relative exposure per layer `f = (1, 0.22, 0.06)` (`LEAK_LAYERS`). A weak leak exposes only the red layer and prints red; a stronger one adds green (orange, then yellow) and a saturated one reaches blue (white). Where each step falls, and what colours they are, comes from the stock: on a black frame the same burn prints orange-cream on Vision3 500T→2383, peach on Portra 400 (scan) and saturated red-orange on Velvia 50 (slide).
- *Strength.* The slider is exposure at the leak's core, `E0 = 0.18 · 2^(−2.5 + 10·leak)` in source-linear units (0.18 = grey card), so 0.1 is a faint red-layer fog and 1 is about five stops over white. The back-door glow spreads wider, so its core is weaker (×0.45).
- *Geometry.* Three sources: **Glow** (back-door gap: a broad wash from outside the frame, from the chosen edge or one picked per shot), **Edge burn** (edge gap: light along a whole edge, strongest around *Along the edge*) and **Canister lip** (a narrow slot at one point of an edge that fans into the frame). *Burn depth* sets the diffusion length `R` through the base.
- *Diffusion through the base.* For a line source the Gaussian core integrates to an erfc of depth, plus an exponential tail: `P(x) = 0.75 · ½ erfc((x − 0.55R)/(0.4R)) + 0.25 · e^(−x/0.22R)`; the lip uses the same form on a stretched radius.
- *Ragged front.* Fractal noise (fBm) warps the depth (fine streaks pointing into the frame over a slower wander) and modulates the exposure log-normally. The noise is seeded per roll (`leakSeed`, *New roll* in Develop) plus a per-photo frame number, so every frame on the roll has its own burn while a clip keeps one shape for its whole length. *Burn drift* (video) moves it slowly; *Sprocket holes* shade the light piping through the rebate at the gauge's perforation pitch, leaving periodic lobes that fade with depth.
- *Responds to the picture.* The leak adds to the scene's exposure before the shoulder, so it is vivid over dark areas and swallowed by bright ones. Measured on 10 licensed frames with the same settings: leak visibility vs the luminance underneath, r = −0.96; at the same depth the leak changes dark pixels (L* 0–10) by ΔE00 27 and bright ones (L* 80–90) by 1.3.
- *Old files.* `leak`, `leakType` (`glow`, `burn`, new `lip`), `leakEdge`, `leakSize`, `leakPos`, `leakDrift` keep their meaning; `.kinora` files from before load unchanged and render the same kind of leak in the same place, now coloured by the stock. New keys: `leakSprocket`, `leakSeed`.

**Halation (multi-bounce, layer-aware).** Light that passes the emulsion reflects off the back of the base and re-exposes it, bounce after bounce: `E' = E + h · Σ_k a_k · w ⊙ (G_{σ√k} * S − S)⁺`, k = 1..3, `a_k ∝ 0.45^(k−1)` normalised (`HAL_BOUNCES`). `S` is the scene light: a display-referred source stores lamps and specular highlights at white though they were many times brighter, so it is recovered with a smooth expansion (×1 below 0.5 linear, ×8 at clip). Only light arriving from brighter surroundings adds (the `⁺`), so uniform areas, and with them the stock's published curves, are untouched. Per channel layer weights `w = (1, 0.16 + 0.42·colour, 0.05 + 0.13·colour)`: the red layer sits next to the base, the blue behind the yellow filter. A red lamp therefore halates strongly and a blue one hardly at all, and the halo's colour (red, orange, amber) emerges through the film's curve rather than from a tint. The first-bounce radius is a physical length (`(0.1 + 0.4·spread)` mm of base path) divided by the frame width (65mm 52.5, Super 35 24.9, Super 16 12.5, Super 8 5.8 mm), so the same halation is larger on a small gauge. Bounces 2 and 3 are the first blur applied again (widths add in quadrature: σ√2, σ√3).

**Grain from particles (density space, real-time).** Per layer, a pixel holds `n = A_pixel / A_particle` grains, each developed with probability `p = D / Dmax`, so the developed count is binomial with variance `n p (1 − p)`; the grain density is `D_g = N · Dmax / n`, giving `σ_D = Dmax · sqrt(p(1 − p) / n)`. On the GPU the binomial is replaced by a Gaussian with the same mean and variance. `D` is estimated on a generic negative (γ 0.6, grey card at 0.95 above base, fog floor 0.1, `Dmax` 2.6). The Gaussian field comes from a precomputed, seeded, tileable 512² noise texture already blurred by one dye cloud (σ = 1 texel), four independent fields (one per layer plus a shared one; the layers' clouds overlap, so the shared part dominates, and the blue layer's clouds are largest). The cloud size is the gauge's (frame-relative); a pixel larger than a cloud averages `(cloud/pixel)²` of them. Push (Print Lab) coarsens the grain (fewer, larger developed clumps). The fluctuation enters as exposure (`δlogE = δD / γ`), so the print curve shapes how much shows: highlights compress, the deep shadows of a print (a thin negative) stay clean, mid-tones carry most. Because a contrasty look prints grain harder, the amount is normalised by the look's own mid-grey contrast (from the LUT), so *Amount* means about the same on every look. *Crystal* grain is unchanged. Printed RMS vs exposure is in the validation sheet `grain_vs_density.png`: it rises with density and flattens, the trend of the diffuse RMS granularity curves in Kodak datasheets.

**Video tape.** `tape` (0–1, `client/src/lib/lab/tape.ts`) models the recorded signal rather than a colour: brightness keeps about 240 lines across the picture and colour about 40, delayed to the right; the player's sharpening leaves halos; each line slips by its own amount, bending at the top and tearing at the bottom where the heads switch; a tracking band, dropouts, line noise and scan lines go on after the look, along with the recorder's on-screen text (`tapeText`: none, date, play). Widths are fractions of the frame, so tiles, preview and export match (max 1/255 apart). It is renderer-only: a `.cube` carries the VHS colour, never the tape. VHS and Hi8 use it; in Develop it is Texture → *Video tape*.

**Layer interaction (DIR couplers).** As a layer develops it releases inhibitor that diffuses a short way (~30 µm) and slows development in its own and the other layers. On negative density `D ≈ γ log10 E` with a small lateral Gaussian `G`: self-inhibition `D'_m = D_m + a (D_m − G*D_m)` (edge contrast) and an inhibition matrix `b (I − J/3)` between layers, `D'_m += b (G*D_m − mean_k G*D_k)` (colour separation). Both terms vanish on uniform grey patches, so grey ramps keep the stock's published curves. *Layer interaction* (Texture → Sharpness) defaults to 0; at 1 it raises mean chroma by about 20% on a typical frame.

**Diffusion filters.** In front of the lens a fraction `p` of the light is deflected into the filter's spread function: `E' = (1 − p) E + p · K * E`, `K = w_halo G_halo + (1 − w_halo) G_bloom`, on scene light (the same expansion as halation). Families (generic names): **Mist** (halo plus a broad veil that lifts the shadows), **Black Mist** (dark particles absorb the veil: only light spilling into darker surroundings shows, blacks stay black), **Glimmer** (a tight sparkle around highlights) and **Bloom** (broad). The existing mist amount and spread drive it; older edits and the Mist Compact body use Black Mist, the closest match to the previous filter.

**What a `.cube` can and can't carry.** A LUT maps colours, not places, so none of these spatial effects (leaks, halation, grain, DIR's lateral spread, diffusion) can go into a `.cube`, `.3dl` or HALD; they are in the preview, the finished photo and video exports and before/after exports, where Kinora renders every pixel. LUT exports are unchanged by this work.

**Spectral upsampling.** The film simulator already turns RGB into a smooth spectrum for the film's own exposure. Leak and halation exposure are added in RGB before that step, with layer weights; a spectral treatment of stray light (Hanatos / Mallett–Yuksel style upsampling of the leak's own spectrum) is not done.

**Validation.** Effects off: byte-identical renders for every look (129 looks), and every look's LUT exports (`.cube` 33, film LUTs, Resolve log LUTs) hash-identical, so style distinctiveness is unchanged (library minimum ΔE00 6.1). With each look's own default texture (grain and halation on most looks), against the previous engine on three frames each (ΔE00 of 8×-box-averaged renders, so grain noise averages out): 381 renders without a leak, mean 0.30, median 0.22, 90th percentile 0.82, max 1.8. The shifts come from grain now following the print curve (cleaner deep shadows, a little more in the mid-tones) and from halation now landing per channel on darker neighbours. Looks with a default leak move more (Neon Drugstore 5.1–5.7, Disposable 0.9–3.3): their leak is now exposure on the film, coloured by the stock, rather than a painted gradient.

## Recipe codes

Every Kinora look, and every edit built on one, has a short **recipe code** (レシピコード) that carries the look and its settings as text: the look, its Print Lab negative, print and process, the grade, texture and skin. People share it on X, LINE or note as text, or as the QR code printed on the recipe card. Pasting a code in Develop (**Looks → Paste recipe code**) or opening `/r/<code>` puts the look on a photo: your latest photo, or the sample when you have none. Your crop, the phone-unbake setting and RAW/metadata values stay with the photo and never travel. Codes are built in `client/src/lib/lab/recipecode.ts`; tests are in `recipecode.test.ts` (`npm run test:client`).

**Format, version 1.** `K` + a version digit + base64url (no padding) of the payload followed by a CRC-16/CCITT-FALSE of `"K1"` + payload, big-endian.

| Part | Bytes |
|---|---|
| Look id | 1 byte prefix index (`""`, `style-`, `film-`, `style-cp-`, `body-`, `dig-`) + 1 byte length + ASCII rest of the id |
| Fields, repeated | 1 tag byte. Bit 7 clear: a zigzag LEB128 varint of the value × the field's scale (100 for sliders, 1 for push, crossover hue and the roll seed, 10 for printer points; booleans are 0/1). Bit 7 set: a length byte and that many bytes (an enum or stock id as ASCII; the grade as compact JSON with numbers to 3 decimals and sorted keys). An empty byte string means *unset*: the look's own value is removed, e.g. its grade or its Print Lab override. |
| Checksum | 2 bytes |

Only fields that differ from the look as Kinora designs it (`DEFAULT_PARAMS` + `pickLook(look)`) are written, so a plain look is 10–29 characters and a look with a few changes stays under about 60. Field tags are the index into the version-1 field table and are **append-only**: never reorder or remove one. A decoder skips tags it doesn't know (a code from a newer Kinora opens without the newer settings and says so), and a test keeps a frozen version-1 code decoding forever. A later layout gets a new version digit and its own decoder branch; older digits keep theirs.

**Errors.** Every failure has a plain message: not a code (format), a mistyped or cut-off code (checksum), a code from a newer Kinora (version), or a look this version doesn't have yet (look). An imported or matched LUT can't travel as text: its recipe card says to share the `.kinora` file instead.

**QR code.** The recipe card PNG prints the code and a QR code of `https://<site>/r/<code>` (the website address inside the iPhone app). The encoder is Kinora's own (`client/src/lib/qr.ts`, about 200 lines, no dependency): byte mode, error correction level M, versions 1–10, automatic mask choice. It was checked against an independent decoder for every version.

## Lab time (ラボ時間)

Roll mode in Shoot can send a finished roll to the lab before you see it, the ritual of dropping off film: **Now** (the default; frames appear as they're shot, as before), **1 hour**, or **Overnight** (ready at 7:00 the next morning, local time; a roll finished after midnight is ready at 7:00 that morning, and 7:00 holds across daylight-saving changes).

- While a roll with a wait is in the camera and at the lab, its frames stay out of sight everywhere: Develop's gallery, Home, the Looks page's preview photos and recipe links. The roll shows in Develop's Rolls row as *Shooting* or *In the lab · 42 min*, and opens as an undeveloped contact sheet (blank negatives with edge numbers) with a countdown and "Your roll is in the lab".
- When it's ready the frames appear, the roll row says it's back, and a notification shows if the person allowed notifications for the site (asked only from the "Tell me when it's ready" button) and Kinora is open. A web page can't wake itself when closed, so otherwise the roll is simply developed the next time Kinora opens. The iPhone app will use local notifications (not built yet).
- **It's free, and there is no paid skip, ever.** "Develop now" sits in the roll's *Lab settings* for anyone who changes their mind; on a roll still being shot it switches that roll back to showing frames as they're shot.
- Stored on the device next to the gallery (IndexedDB store `rolls`, database version 4: id, lab time, frames, finished and ready times), so the wait works offline. Logic and tests: `client/src/lib/lab/shoot.ts`, `shoot.test.ts`.

## Shoot sounds

Shoot has its own sounds: a mechanical **shutter** click (two curtains and a low body thump), the **film-advance** ratchet after each frame, a **rewind** whirr when a roll is finished, and soft dial detents. They're synthesised with WebAudio from noise and tones each time they play (`client/src/lib/sound.ts`), so nothing is recorded or licensed.

- One setting, from the speaker button in Shoot's top bar: **Off** (no sound, no vibration), **Haptics only** (振動のみ), **Quiet** (静音, the default) and **Normal** (標準). It's saved on the device (`kinora.sound`). Quiet is the default because Japanese reviews of camera apps keep complaining about loud shutters that can't be turned down; muting is two taps.
- Device mute: on Safari 17+ the audio session is set to *ambient*, so the iPhone's silent switch mutes it; everywhere else the browser's volume and mute apply, and nothing plays while the page is hidden.
- Sound is separate from reduced motion: reduced motion stops movement, the sound setting decides sound and vibration.
- Haptics use `navigator.vibrate` (Android, Chrome); iOS Safari has no web vibration, so on iPhone the web app's haptics-only mode is silent.
- In the iPhone app's RAW camera, iOS plays its own shutter sound for every capture, and in Japan the system requires it, so Kinora adds only the advance and rewind there and can't make that shutter quieter.

## Three Print Lab looks for Japan, and the Seasonal chip

Three styles built with the engine (Print Lab negative, print and process, then a light grade, texture and skin settings), with Kinora's own names:

| Look | Family | Print Lab | Character |
|---|---|---|---|
| **Sakura Print** (桜), seasonal: Spring | Light & time | fine-grain daylight negative, soft print lightly pre-flashed (25%), printed 4 points light and 2 points magenta | soft pastel pinks, airy highlights, fresh pale greens, rosy skin |
| **Tokyo Night Print** | Cinema | fast tungsten negative, standard print, printed a point light, 2 points cool and 1.5 magenta | tungsten-balanced neon night: warm practicals read white, signs split cyan and magenta, deep blacks that keep detail |
| **Cine Vlog** (シネマ風) | Creator | daylight negative, standard print, printed 3 points light with 1 point less green light | one-tap cinema for iPhone and DJI clips: gentle contrast, soft highlights, calm teal shadows, even skin |

**Distinctness** (average ΔE00 over the style test photos, the library tool in the scratch `styles/measure.ts`): Tokyo Night Print is 13.2 from Neon Drugstore and 13.2 from Tungsten Night Print (12.9 from Neon Night), and at least 6.2 from every look in the library (nearest: Tungsten Glow). Sakura Print is at least 6.9 from every look (nearest: Bright Korean) and Cine Vlog at least 6.2 (nearest: Faded Summer Print). The three are 11–17 apart from each other.

**Skin** (fair / medium / deep groups of the licensed face set, mean skin hue shift and lightness against neutral): Sakura Print −19° / −9° / −16° (rosier, as a pink look should be), lightness ×1.08 / 1.06 / 1.08; Tokyo Night Print −13° / −8° / −3°, ×0.96 / 0.97 / 0.95; Cine Vlog +24° / +18° / +33° (warmer, the house look's range), ×1.09 / 1.09 / 1.05. Deep skin keeps parity with fair skin on all three.

**Seasonal.** A style can carry a season (`season` in `styles.ts`: label and months). The **Seasonal** chip (季節) in Develop, Shoot and the Looks page lists seasonal looks, the ones in season this month first; while one is in season the chip sits right after All, otherwise at the end. Out of season a look stays in its family and the library all year. Sakura Print is in season March to May.

All three are ordinary looks everywhere else: Develop and Shoot pickers, recipe cards and codes, and every LUT export. The CI LUT hash gate covers the existing looks only and is unchanged (16/16 byte-identical). The Cine Print LUT pack (`CINE_PRINT_PACK`) is a fixed list and doesn't include them, so no pack was rebuilt. The landing page's counts (95 styles; Cinema 17, Creator 6, Light & time 9) were updated to match (`npm run landing:check`).

## Japanese labels

The recipe-code, lab-time and Shoot-sound components show Japanese alongside English (English first, or Japanese first when the browser's language is Japanese): option names, buttons, the lab's waiting state, notes and the recipe-code errors. The strings are simple keys in `client/src/lib/i18n/features.tsx` (`STRINGS`, the `Bi` component and `tr()`), scoped to these components only. Translating the whole app (one Japanese font family, re-written rather than translated copy, a Japanese App Store listing) is a separate project and not done here; the look names stay English, with a Japanese name alongside where a look has one (桜, シネマ風).
