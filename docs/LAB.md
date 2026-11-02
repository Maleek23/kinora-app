# Chroma Lab

Chroma Lab (`/lab`) is the mobile-first photo editor in CHROMA. Make a look on any device, check how it reads on other screens, and take it into any editing app.

<table>
  <tr>
    <td width="33%"><img src="images/lab-phone.png" alt="Chroma Lab editor on a phone with grain and halation" width="100%" /></td>
    <td width="33%"><img src="images/lab-phone-export.png" alt="Chroma Lab export sheet listing formats and the apps that use them" width="100%" /></td>
  </tr>
</table>
<img src="images/lab-desktop-device.png" alt="Chroma Lab on desktop simulating an Android phone in Vivid mode" width="100%" />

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
| JPEG | Social and messaging. The only export that includes grain, halation and crop. On phones it opens the share sheet. |

LUTs carry color only; texture and crop are spatial and can't live in a LUT. Lightroom can't load LUT files, so use the JPEG export or Photoshop's Color Lookup there.

## How it's built

- `client/src/lib/lab/pipeline.ts`: the color transform, looks, device profiles and the `.cube` / `.3dl` / HALD writers.
- `client/src/lib/lab/renderer.ts`: WebGL2. The LUT is uploaded as a half-float 3D texture; halation, grain and device emulation run in the fragment shader. The same renderer produces the full-resolution JPEG.
- `client/src/lib/lab/gallery.ts`: IndexedDB storage for originals and settings.
- `client/src/pages/lab/Lab.tsx`: the UI. Bottom tab bar and sheets on phones, side panel on desktop, safe-area aware, installable through the existing web manifest.

Everything runs in the browser. No account, upload or server round-trip is needed to edit or export.

## Device preview is an approximation

Each profile models typical differences (gamma, black level, peak white, saturation and white point) rather than measuring a specific display. Use it to catch looks that fall apart on common screens, not as a calibrated soft-proof.

## Product direction

Research notes on Chromagraph Camera (Oct 2026), which shaped the Lab's UI patterns:

- Sources: [App Store listing](https://apps.apple.com/us/app/chromagraph-camera/id6803329435), [Chromatic Applications](https://chromaticapplications.com/chromagraph/chromagraph), [AppleInsider](https://appleinsider.com/articles/26/10/28/rian-johnsons-chromagraph-camera-app-brings-his-cinematic-style-to-your-iphone-photos).
- Patterns we adopted: a dark, photo-first editor; bottom tool tabs (Tone / Color / Texture / Crop); grain and halation as first-class texture controls; a non-destructive gallery grouped by date.
- Where Chroma differs: users make their own looks instead of one fixed look; the looks export to every editing app; a device preview shows how a look holds up across screens.
- Gaps users have raised with Chromagraph that are worth covering here: output sharpening for RAW sources, and editing that's easier to learn.

Next steps worth considering:

1. RAW (DNG) decoding in the browser, then output sharpening.
2. Save looks to the account so they sync between phone and desktop.
3. Live camera with the look applied in the viewfinder (native wrapper, e.g. Capacitor).
4. Send a look straight to Resolve through the existing Resolve bridge.
