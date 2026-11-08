# Changelog

What changed in Kinora, written for the people who use it. Newest first. Each release lists **Added**, **Changed** and **Fixed**. Versions follow SemVer once releases are tagged (`1.4.2`: minor for features, patch for fixes); until then entries are grouped by date. Drafted from the git history; edit freely before publishing.

## Unreleased

### Added
- **Help centre** at `/help`: answers on saving and exporting, the preview versus the live site, DaVinci Resolve Simple and Color managed (DWG) projects, DJI D-Log M, iPhone Apple Log, why texture isn't in LUTs, formats and sizes, plans, refunds, privacy and contact. Linked from the top bar, the footer, the app sidebar and Settings.
- One contact address everywhere, set by the site owner (`SUPPORT_EMAIL`).
- Ready for one-step hosting: a Render Blueprint (web service plus Postgres), a Dockerfile, a health check at `/api/health`, and a deploy guide.
- Automatic checks on every change: type check, production build, a colour check that fails if any exported LUT changes by a single byte, and a browser test of the landing page, Develop and an export.

### Changed
- `/support` now opens the help centre.
- Works with any Postgres database, not only Neon.
- Password-reset and LUT emails link to the site's own address and come from Kinora.

### Fixed
- Signing in to a production build over plain `http://localhost` now keeps you signed in; deployments behind HTTPS still get secure cookies.
- The production server no longer needs the development tools installed to start.

## 8 November 2026

### Added
- **Plans: Free, Plus and Pro**, with prices from Stripe and a refund policy page.
- **Compare looks**: up to six looks side by side across many photos.
- **Recipe cards**: a picture of what's inside a look or an edit, to share.
- First-party visit counts with a random ID and no tracking cookies; the iPhone beta waitlist.

### Changed
- One Kinora brand across the site and app: shared colours, type and names.
- The iPhone Shoot screen says the live view shows colour and texture comes in Develop.
- Light leaks use a headroom LUT in Reel, the diary film and the live camera.

### Fixed
- Camera errors explain what went wrong; larger tap targets; the camera top bar wraps on narrow phones.
- Compare shows its first two rows straight away.
- Removed the old LUT-solver Tool page and the parts only it used.

## 4 to 7 November 2026

### Added
- **Export**: full-size photos rendered in tiles, 16-bit PNG and TIFF, and video quality presets (Standard, High, Master).
- **Skin**: deep skin detail, calmer fair skin in eight looks.
- **RAW**: full-resolution demosaicing.
- **LUT packs** baked from the current engine, including the Kinora Cine Print family.
- **Resolve Color managed (DWG)** LUT export, checked against Resolve's own output transform.
- **Print Lab**, cine-print recipes and more camera log inputs.
- **Physical film effects**: leaks as exposure, multi-bounce halation, particle grain, development (DIR) effects and diffusion filters.
- **Style Library**: 68 creative looks in eight families, including Neon Drugstore night and an edge-burn light leak.
- **Adaptive skin**: skin line, protect mask and auto balance.
- **Reel**: clip length presets, a clip diary, an opening montage, captions and per-clip sound.
- **Shoot modes**: tactile dials, a light meter, Roll and Reel.
- Sliding before/after and tap-to-compare.
- A live darkroom on the landing page, with 4K and RAW renders, and the technical notes page.
- Validation tools: LUT round-trip check, film-pair scorer and a validation kit.

### Changed
- Film stocks grouped under one Film chip.
- Before/after frames sit on a soft blurred background.

### Fixed
- DJI RAW tiles decode correctly.
- A failed photo save in Develop is reported instead of passing silently.

## 2 to 3 November 2026

### Added
- **Kinora** (renamed from Chroma), with four places: Home, Shoot, Develop and Look Lab.
- **Develop**: spectral film emulation as the default looks, the K-1 Kinora Print house look, film white balance, a Grade tab (colourist grade before the film, with curves), and texture in the order it happens on film.
- **Camera log input and Resolve LUT export** for Blackmagic Gen 5, DaVinci Intermediate, Sony S-Log3, ARRI LogC3 and LogC4, Panasonic V-Log, RED Log3G10, Canon Log 3, Apple Log and Rec.709 camera video (DJI and others).
- **RAW**: open DNG and Apple ProRAW files, with the DNG colour chain, active-area crop and lens-shading maps; RAW photos auto-expose on import.
- **Look Lab**: build a look from reference pictures, learn a look from before/after pairs (even when they aren't lined up), and a try-it workspace.
- **.kinora look files** (plain-text JSON) to save and share looks.
- **Looks page** with real photo previews, categories, favourites and hiding.
- **Camera bodies**: lens, mist, digital sensors, date stamp and frames.
- **Video**: frame-accurate export with correct BT.709 tags and an HDR notice.
- **iPhone app**: a Capacitor shell with a native RAW camera and a live film look in the viewfinder, a cloud TestFlight build and an installable web app.
- Back and forward navigation across the app.

### Changed
- One app shell with a phone tab bar, plain names and clearer copy.
- Photo metadata is read on import and Display P3 colour is kept.
- Reference matching copies colour fully and brightness only partly.

### Fixed
- Halation glows onto darker surroundings, not across bright skies.
- Learning from pairs no longer drifts on colours the pairs didn't show.
- WebM and MKV videos are accepted for video LUTs; bad uploads get a clear error instead of a server failure.
