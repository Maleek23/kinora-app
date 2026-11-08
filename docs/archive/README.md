# Archived documents

These files describe Kinora's predecessor, CHROMA, and its earlier pricing (Free, Creator, Pro, Studio; pay-per-use LUTs; Replit hosting and untitld.co addresses). None of it is current. They are kept so old decisions can be traced.

| File | What it was | Replaced by |
| --- | --- | --- |
| `CREATOR_TIER_SPEC.md`, `FREE_TIER_SPEC.md`, `PRO_TIER_STATUS.md`, `FEATURE_TIERS.md` | Tier specs for Free / Creator / Pro / Studio | `shared/tiers.ts` (the single source of truth) and the Plans page (`/upgrade`) |
| `QUICK_REFERENCE.md`, `ROADMAP.md` | CHROMA's 2025 feature roadmap | The operating plan's roadmap (Now / Next / Later, RICE) |
| `DEPLOYMENT-replit-2025.md` | Replit deployment guide | `docs/DEPLOY.md` |

## Current plans, in brief

The amounts charged come from Stripe Price IDs in the environment; the numbers below are the display prices in `shared/tiers.ts` on 8 November 2026.

| | Free | Plus | Pro |
| --- | --- | --- | --- |
| Price | $0 | $4.99/mo or $39.99/yr | $9.99/mo or $79/yr |
| Looks | 24 starter looks | Full library | Full library |
| Photo export | 2K, 8-bit | Full resolution, 16-bit, tiled | Same |
| LUTs | 3 a month, 33³ .cube, Rec.709 | Unlimited 33³ | 65³, log and DWG, .dctl |
| Look Lab | 1 look a month | Unlimited | Unlimited |
| Video | 15 s, 1080p | 3 min, 4K | Unlimited, 4K |
| Saved LUTs | 3 | 30 | Unlimited |
| Check & Repair, batch | No | No | Yes |
| Resolve / Cine Print packs | No | Buy | Included |

Old stored tiers still work: `creator` reads as Plus and `studio` as Pro (`normalizeTier`).
