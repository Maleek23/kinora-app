# Kinora Studio: admin video portal (draft spec)

Where: `/admin/studio`, inside the existing Admin portal (admin-only, same auth).
Goal: one place to make any kind of video for Kinora (TikTok, Reels, Shorts, App Store previews, landing page loops) and keep them in a library with captions and links.

## Three engines, one library

| Engine | What it's for | How it runs | Cost / speed |
|---|---|---|---|
| **1. Templates** (our own code) | Repeatable formats: before/after wipe, look reveal, 1-second series, carousel→video, pack trailer | Server job (existing `runJob` worker pool): grades real clips with our own `.cube` via ffmpeg `lut3d`, draws text/UI as HTML frames in headless Chromium, encodes with ffmpeg | Pennies per video, 10–60 s, no AI |
| **2. Brag** (latent-spaces/brag, MIT) | One-off launch/feature videos: "new pack", "Look Lab is live", version launches | Worker runs the `brag-slim` skill through the Claude Agent SDK against the live site and a short brief (tone, format, focus) | Uses Anthropic API credits, ~10–20 min per video |
| **3. AI b-roll** | Generated scenes we can't film: mood shots, transitions, 3D | **Omma Studio** (omma.build) has no API, so you make clips there by hand and upload them to the library. Option later: call the same model families (Seedance, Kling, Veo) directly through fal.ai with a key | Omma Pro $39/mo (3,000 credits), or fal.ai pay-per-clip |

All three write to the same **Library**: MP4 plus poster plus caption plus hashtags plus UTM link to `/get` or `/welcome`, stored in R2, with a status (draft, approved, posted).

## Admin screens

1. **New video**: pick a type (template or Brag or upload), format (9:16, 1:1, 16:9), look/pack, clips/photos, copy, and duration. "Render" queues a job.
2. **Jobs**: a live queue with progress, logs, and a cost estimate per job. Jobs can be retried or cancelled.
3. **Library**: a grid of finished videos. Each one has preview, download, copy caption, copy UTM link, mark as posted, and archive.
4. **Templates**: the list of template types, each with a sample video and its inputs.

## Data model

- `studio_jobs`: id, type, engine, params(json), status, progress, log, cost_cents, created_by, timestamps
- `studio_assets`: id, job_id, r2_key, kind (mp4/jpg/txt), format, duration, caption, utm, status, posted_at, platform

## Rules baked in

- **Honest before/after:** the "before" is the real ungraded clip and the "after" is the real Kinora LUT. Both are checked by ffprobe and stored with the look id and version.
- **AI-made labelling:** AI-generated b-roll (Omma or fal) is tagged `ai_generated` in the library. When posted, use TikTok's AI-content label. It is never presented as Kinora output.
- **Licensed footage only:** your own clips or licensed stock. Uploads ask "I own this / licensed".
- **No secrets in videos:** Brag runs get no env or admin data, only the public site.
- **Keys stay out of chat:** the Anthropic and fal keys go in server env (Render) via secure forms, never in chat.

## Build order (once the repo is connected)

1. The Library and the upload engine, so Omma clips and brag outputs have a home on day one.
2. Template engine: before/after wipe first, then the 1-second series.
3. Brag engine as a queued job.
4. Optional: the fal.ai engine.

## Open, to decide together

- Which video types come first. We'll go through types and samples next.
- Whether Studio posts straight to TikTok (TikTok Content Posting API needs app review), or stays download-and-post manually for now.
