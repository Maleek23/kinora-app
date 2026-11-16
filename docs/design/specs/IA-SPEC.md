# Kinora: information architecture v2 (draft)

Principle: **Make → Keep → Share.** Shoot or import (make), develop with a look, keep it in your library (rolls, trips), share it to the Darkroom (community), where someone else taps "Use this look" and the loop restarts.

## Levels

| Level | What it is | Pattern | Examples |
|---|---|---|---|
| L0 | App shell | Bottom pill tab bar (5 slots, raised center), plus top-right global actions: search, notifications/lab inbox | always visible on tab roots; hidden in editor, camera, post, look page |
| L1 | Tabs | Tab root; each tab keeps its own back stack | Home · Darkroom · Shoot · Library · Me |
| L2 | Sections inside a tab | Segmented control or horizontal chips under the title | Darkroom: For you / Following / Looks / Challenges |
| L3 | Detail pages | Push (slide from right) with back; deep links land here | Post, Look, Creator profile, Roll, Trip, Pack |
| L4 | Focused tasks | Full-screen modal with Cancel/Done (no tab bar) | Develop editor, Camera, Look Lab, Create shared roll, Trip builder, Export, Paywall |
| L5 | Quick choices | Bottom sheet or popover over the current screen | Use-this-look picker, share sheet, film-stock picker, compare, invite |

Rules:
- Any core action is **at most 3 taps** from a tab root.
- **Shoot is reachable from everywhere** (the center tab). Develop opens from any photo.
- **Creation is modal (L4) and browsing is pushed (L3).** Users always know whether they're "making" or "looking".
- **Deep links go to L3** with a back button to the tab root: look code `/l/CI-03`, roll invite `/r/xxxx`, trip share `/t/xxxx`, profile `/@handle`.
- Sheets never stack more than one deep. A second choice replaces the sheet's content.
- The tab bar hides on L3 media pages (post, look) so the photo gets the whole screen. A sticky action dock replaces it.

## L1 tabs → L2 → L3

### 1. Home ("Today")
- Continue: the last edit, plus rolls developing (countdown) and rolls ready (reveal)
- Trips: auto-suggested ("Looks like a trip: Japan, 12–19 Oct · 214 photos") → Trip (L3)
- Look of the month (Plus), with this week's challenge
- From the Darkroom: 3 posts → Post (L3)
- First run only: the welcome / intro (L4 onboarding) → pick a look on a sample → import your photo → develop

### 2. Darkroom (community)
- L2: For you · Following · Looks · Challenges
- L3: Post → Creator profile, Look page → "Use this look" (L5 sheet → L4 Develop with the look pre-applied)
- L3: Challenge → entries grid → Enter (L5 pick photo)
- Search (L0 global): looks, creators, places, film stocks

### 3. Shoot (center, raised)
- L4 Camera. Modes: Photo · Roll (24/36 frames, develops later) · Video
- L5 film-stock picker (real renders, Plus locks)
- "Start a shared roll" → L4 Create roll → L5 Invite → L3 Roll lobby → Developing → Reveal (contact sheet)

### 4. Library (yours)
- L2: Photos · Rolls · Trips · Looks · Exports
- **Photos:** a grid with filters (look, camera, place, date). Multi-select → batch apply a look, add to a trip, or export.
- **Rolls:** solo and shared rolls → Roll (L3) → Contact sheet
- **Trips:** a map of all trips → Trip (L3): map, day timeline and places → Trip builder (L4)
- **Looks:** Saved · Mine (Look Lab creations) · Packs owned → Look (L3) → Get LUT / Export (L4)
- **Exports:** LUT files (.cube by target: CapCut, Resolve, Apple Log, D-Log M), PowerGrades, share videos

### 5. Me
- Profile (public view) with stats (rolls, looks shared, uses, followers) and Edit
- Creator: my looks' uses, creator code and earnings
- Plan: Free / Plus / Pro, packs, restore purchases
- Settings: appearance, sounds & haptics, language (EN/JA, more coming), privacy (location in trips, private rolls), account, delete account

## Trips (new)

**Trigger:** select photos (Library → Photos → Select → "Make a trip"), OR auto-detect: Kinora clusters photos by date gap (>36 h breaks a trip) and distance from home (>100 km).

**Read on device:**
- EXIF date/time (DateTimeOriginal plus OffsetTime)
- GPS lat/lng/altitude
- camera make/model, lens, focal length
- Live/HEIC

Nothing is uploaded to do this.

**Build:**
1. **Days:** group by local calendar day.
2. **Places:** cluster within a day by distance (~300 m) and time (~45 min).
3. **Place names:** reverse-geocode on device (iOS CLGeocoder; on web, a bundled offline city list, coarse).
4. **Route:** order by time and draw the path.

**Trip page (L3):**
- **Hero:** an interactive map with numbered pins per place and the route line, with a day scrubber under it ("Day 3 · Kyoto").
- **Map ↔ timeline sync:** tapping a pin scrolls the day timeline, and scrolling the timeline moves the map.
- **Place cards:** a photo strip, the time, the camera, and the look used.
- **Actions:**
  - "Develop whole trip": one look for the trip, or one look per day, batch-applied (L4)
  - "Make trip video": a Studio template (map flyover plus photos, 9:16)
  - "Share trip": a link with a privacy choice (exact pins / city only / no map)
  - "Turn into shared roll": invite the people who were there

**Privacy:**
- Location is used on device.
- Shared trips default to **city-level**, and exact pins are opt-in.
- GPS is stripped from exported photos by default, with a toggle.
- **Note:** iOS Safari often strips GPS from photos picked via the web file picker. The native app reads PHAsset.location directly. On the web, desktop or Files-picked originals keep their EXIF.

## Key flows (screens in order)
1. **First run:** Welcome → pick a look on a sample → import your photo → Develop → Save → (lazy) create an account to keep it
2. **Use a community look:** Darkroom → Post → Use this look → pick a photo → Develop (pre-applied) → Save / Post to Darkroom
3. **Shared roll:** Shoot → Start shared roll → Create → Invite → Lobby (shoot) → Send to lab → Developing → Reveal → Share sheet / Post
4. **Trip:** Library → Photos → Select → Make a trip → reading metadata (progress) → Trip page (map + days) → Develop whole trip → Make trip video / Share
5. **Make and sell a look:** Library → Looks → Look Lab (reference photo) → tune → Publish to Darkroom → uses grow → Creator stats in Me
6. **Get LUTs for an editor:** Look page → Get the LUT → target (CapCut / Resolve / Apple Log / D-Log M) → Export (L4) → install guide

## Design layers
- **Instrument (tools):** Safelight. Amber #FF9A3C, LCD readouts, dials, Barlow Condensed for labels. Used in the camera, editor, export and lab countdowns.
- **Editorial (browsing):** frosted glass over blurred photos, Instrument Serif for names and titles, Archivo 900 for magazine covers. Used on Home, Darkroom, posts, profiles and trips.
- **Shared:** Inter for UI, the pill tab bar, look-code chips everywhere, and the micro-interactions (shutter, detent, bell, morph-to-check). Every look preview is a real engine render.
