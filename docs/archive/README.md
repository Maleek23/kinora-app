# Archived documents

These files describe Kinora's predecessor, CHROMA, and its earlier pricing (Free, Creator, Pro, Studio; pay-per-use LUTs; Replit hosting and untitld.co addresses). None of it is current. They are kept so old decisions can be traced.

| File | What it was | Replaced by |
| --- | --- | --- |
| `CREATOR_TIER_SPEC.md`, `FREE_TIER_SPEC.md`, `PRO_TIER_STATUS.md`, `FEATURE_TIERS.md` | Tier specs for Free / Creator / Pro / Studio | `shared/tiers.ts` (the single source of truth) and the Plans page (`/upgrade`) |
| `QUICK_REFERENCE.md`, `ROADMAP.md` | CHROMA's 2025 feature roadmap | [The operating plan's roadmap](../OPERATING_PLAN.md#16-roadmap-and-prioritisation) (Now / Next / Later, RICE) |
| `DEPLOYMENT-replit-2025.md` | Replit deployment guide | `docs/DEPLOY.md` |

## Current plans

The current plan limits and display prices are defined in [`shared/tiers.ts`](../../shared/tiers.ts). The operating plan explains how display prices, Stripe Price IDs and charged amounts stay in sync: [Offer and pricing](../OPERATING_PLAN.md#5-offer-and-pricing). This archive does not restate them, so it cannot drift.

Old stored tiers still work: `creator` reads as Plus and `studio` as Pro (`normalizeTier`).
