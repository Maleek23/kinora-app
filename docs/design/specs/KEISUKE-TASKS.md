# Kinora tasks from the Keisuke / FilmLog research

Source: Keisuke's note.com article (iPhone video guide + paid LUTs + ¥660/mo membership + FilmLog app).
Rule: borrow the *business patterns*, never his LUTs, names, copy or images.

Status key: [code] = I build once the repo is connected · [you] = founder action · [content] = filming/posting

## P0: ship with the beta

1. **[code] Input-labelled downloads**
   - Every pack zip contains one folder per input: `for-Apple-Log/`, `for-normal-video (Rec.709)/`, `for-DJI-D-Log-M/`.
   - The PackSheet shows the same three chips.
   - The export targets already exist (Apple Log, D-Log M, Rec.709). This is packaging plus labels.
   - Done when: `ci:packs` checks that every pack has all three folders and a README.txt for each.

2. **[code] App-compatibility checks plus guides**
   - Verify that our `.cube` files load and look right in **Blackmagic Camera** (live LUT preview), **Liit**, **PeekLUT**, **Edits**, **CapCut**, **VN** and **Resolve**.
   - Ship one short install guide per app at `/guides/<app>`, in EN and JA.
   - Add a test that checks the cube header, LUT size (33 or 65) and value range against each app's documented limits.
   - Done when: there's a guide page per app, each with real screenshots. I need you to take the iPhone screenshots for this.

3. **[you] Blackmagic Camera workflow test**
   - Shoot 3 clips in Apple Log at 4K/24 with white balance locked and the Kinora LUT as the monitoring LUT.
   - Send the clips to me. They become guide screenshots, carousel material and a real before/after.

## P1: retention (Plus)

4. **[code] "Look of the month"**
   - Plus members get one new look on the 1st of every month: an in-app drop card, a push via local-notifications, and an email via Resend.
   - Each drop is seasonal, matching the season shipped that month.
   - The data model is a `monthlyDrops` table plus an admin screen to schedule a drop.
   - Done when: a drop can be scheduled 3 months ahead, and non-Plus users see it locked with a preview.

5. **[code] Season collections**
   - Group the existing looks into Spring/Summer/Autumn/Winter shelves on the Looks screen. We have the seasonal looks already; this is curation plus a ShelfRow.

## P2: growth

6. **[content] "1-second" series**
   - A daily 1-second clip per day of the month, each graded with a different Kinora look and the look code on screen.
   - Use our own format, music and text style; don't copy his template.
   - The carousel tool gets a `onesec` template once the real LUTs are back.

7. **[content] Free long guide funnelling to paid packs**
   - "Film-look iPhone video from zero": Season 1 of the series becomes a written guide.
   - EN goes on the site (`/guide`, SEO). JA goes on note.com and links to `/get` with a UTM.
   - The guide stays free; the packs inside it are the upsell.

8. **[you] note.com account** for the JA guide and launch article. Use a Kinora-only account, separate from the employer's.

## Positioning vs FilmLog (for pitch and landing copy)

- **Real film engine.** Negative + print plus halation and grain, not hand-made LUTs.
- **Looks you can tell apart.** Look codes, DNA, tone strip.
- **Look Lab.** Build a LUT from your own reference photo.
- **PowerGrades for Resolve,** plus CapCut recipes.
- **DJI D-Log M and Apple Log,** not iPhone-only.
