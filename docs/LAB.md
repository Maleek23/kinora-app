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
- **Auto balance (per shot).** The detected skin's average hue after the look is measured on a small copy of the photo, or on five frames across a clip pooled into one value (no per-frame flicker), and turned toward the skin line by the chosen strength, inside the mask only.
- **What a LUT can carry:** only the skin line. A LUT maps colours, not places, so Protect and Auto balance (which depend on where the faces are) can't be baked into `.cube` files; the grading app needs its own qualifier/mask for that.
- Cross Process, Day for Night, Music Video Neon, Neon Night and Infrared Glow bring a modest Protect (35–40%) by default; their look elsewhere is unchanged.
- `.kinora` files store `skinProtect`, `skinLine`, `skinRange`, `skinWarmth` and `skinAuto` by name; older files open with all of them off. The measured per-shot balance is never saved with a look.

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

## Camera log inputs

The log LUT export (and the log decode used everywhere else) supports DaVinci Intermediate / DWG, Blackmagic Film Gen 5, Sony S-Log3 / S-Gamut3.Cine, ARRI LogC3 and LogC4, Panasonic V-Log, RED Log3G10, Canon Log 3 and **Canon Log 2** (v1.2) / Cinema Gamut, **Fujifilm F-Log and F-Log2** / F-Gamut, **Nikon N-Log** / N-Gamut, Apple Log, and Rec.709 camera video (DJI and others via the maker's own LUT). The new curves and gamuts use the manufacturers' published constants and were checked against colour-science 0.4.7 (encodings agree to < 1e-7 at 0, 0.1%, 1%, 18%, 90%, 4× and 16× grey; gamut matrices identical). **Apple Log 2** is not included: Apple's description of its curve and wider gamut is not published in a form we could verify, so we don't guess it.
