# Kinora design guidelines

Status: current
Last updated: 30 November 2026
Detailed design source: [`docs/design/`](docs/design/)
Visual tokens: [`client/src/index.css`](client/src/index.css)

This is the short design contract for the app. The prototypes and specs in `docs/design/` go deeper; when they disagree with the shipped UI, the shipped UI and the CSS tokens are the source of truth.

## The idea

Kinora is a film and colour instrument, not a content feed. The screen should feel like paper, ink and a safelight in a darkroom: quiet surfaces, precise marks, and the photograph doing the talking.

Phone first. One clear action per screen. The interface gets out of the way of the image.

## Palette

Use the CSS custom properties in `client/src/index.css`. Do not hard-code brand colours in components.

- **Paper:** the warm light background (`--background`, `--card`).
- **Ink:** near-black text and the primary action (`--foreground`, `--primary`).
- **Safelight:** the single warm accent for focus, active and selected marks (`--ring`, `--accent`).
- **Hairline:** borders and dividers (`--border`, `--card-border`).
- **Muted:** secondary text (`--muted-foreground`). Keep it readable at 12px.

Data visualisations may use the chart tokens. They are for charts, never for brand surfaces or decorative fills.

The previous brand's blue-purple and coral palette is retired. Do not reintroduce it as a Kinora colour.

## Type

- Inter, loaded once from the app shell.
- Use weight and spacing for hierarchy before size.
- Small labels may use uppercase and letter-spacing; body copy stays sentence case.
- No decorative display faces, outlines or gradient text.
- Keep line length comfortable on desktop and let text wrap on phones.

## Layout

- Start from the phone width. Every layout must work at 360px before it is widened.
- Use a consistent spacing rhythm and hairline separators instead of floating cards.
- Prefer open paper and clear columns to card grids, nested panels or dashboard tiles.
- Do not use gradients, glassmorphism, blurred panels, animated orbs or decorative particles.
- One primary action per view. Secondary actions are quiet outlines or text.
- Controls sit close to the thing they change. Avoid settings that are detached from their effect.
- The image is the largest object on the screen whenever a photo or clip is being developed.

## Components

- **Buttons:** ink pill for the primary action; hairline outline for secondary; text for tertiary. Never make a disabled action look active.
- **Focus:** visible safelight ring. Keyboard focus is never removed.
- **Menus and sheets:** use them for secondary choices, not to hide the main action.
- **Dialogs:** only for a decision or a blocking error. Do not use them for ordinary navigation.
- **Inputs:** label above the field, persistent helper text, and an error message that says how to fix the problem.
- **Empty states:** say what the screen is for and give one next action. No fake sample content that looks like the user's work.
- **Loading:** keep the layout stable; use a quiet progress mark rather than a skeleton that jumps.
- **Errors:** plain language, the cause if known, and the next step. Never blame the user.

## Imagery

- Use real Kinora renders for look previews and marketing screens. Do not invent a result in a mockup.
- Show before/after only when both images are real and the same crop.
- Preserve the image's aspect ratio; never stretch a preview to fill a card.
- Texture is part of the native render. A LUT preview is colour and tone only; do not imply that grain, halation or leaks travel inside a `.cube`.
- Do not copy a competitor's name, trade dress, proprietary looks or assets.

## Motion

- Motion explains a change: a sheet opening, a value settling, a before/after wipe.
- Keep it short and interruptible. Respect `prefers-reduced-motion`.
- No ambient animation, parallax or decorative loops.

## Copy and claims

- Describe what the build actually does. If a format, camera or export is not supported, say so.
- Colour claims must name the method and scope. Do not reuse another product's benchmark.
- Say "LUTs are colour and tone only" where it matters. Texture belongs to the native renderer.
- Photos and clips stay on the device. Looks and look preferences are the account-synced data.
- Prefer specific camera/log names over "every camera" or "all formats".
- No false urgency, fake scarcity or invented user counts.

## Accessibility

- Text meets WCAG AA contrast against its actual surface, not just the page background.
- Tap targets are at least 44px where practical, and never below 24px.
- Every icon-only control has an accessible name.
- The app works with keyboard focus, zoom and reduced motion.
- Error and status messages are announced, not only shown by colour.

## Reviewing a change

Before merging a UI change, check:

1. Does it work at phone width first?
2. Is there one clear primary action?
3. Are the colours and borders coming from tokens rather than hard-coded values?
4. Is every visual a real render or a real state?
5. Does the copy match the current build and the measured claims?
6. Does it respect focus, reduced motion and tap targets?

If a change needs a new visual rule, update this file and `docs/design/` in the same PR.
