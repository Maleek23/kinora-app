# @chromatic/color-core

The single source of truth for every colour number Chromatic produces.

**Dependency-free. Pure. Deterministic. Tested.**

```
node --test "test/*.test.ts"     # 26 tests, no npm install
node bin/chroma.ts build --grid 33 --out look.cube --report report.csv
```

Runs on **Node ≥ 23.6** (Node runs the TypeScript directly via type-stripping — no build step, no `node_modules`).

---

## Why this package exists

The application had a colour pipeline but **no way to know whether it was right**: no test suite, no metric, and a "verification" document that was rhetorical. This package is the evidence layer:

- one implementation of the colour math, shared by every surface;
- **CIEDE2000**, validated against the published reference data;
- **tetrahedral** interpolation (the SMPTE/Resolve convention);
- a **per-build validation report** with distributional metrics.

Everything upstream (film emulation, HDR, CAM16, ML) is unmeasurable until this exists. So it comes first.

---

## What it guarantees (and how each is enforced)

| Guarantee | Enforced by |
|---|---|
| ΔE2000 is correct | `test/ciede2000.test.ts` — all 34 Sharma et al. (2005) reference pairs, tol 1e-4 |
| sRGB↔XYZ matrices are right | `test/spaces.test.ts` — derived matrices matched against IEC 61966-2-1 |
| Space transforms round-trip | `test/spaces.test.ts` — sRGB↔ACEScg / ACEScct / Lab, tol 1e-9 |
| Tetrahedral is exact on grid nodes | `test/interp.test.ts` |
| Tetrahedral does not cast on greys | `test/interp.test.ts` — trilinear drift 3.9e-3 vs tetrahedral 0.0 |
| `.cube` layout is red-fastest | `test/interp.test.ts`, `test/determinism.test.ts` |
| Output is byte-reproducible | `test/determinism.test.ts` |
| Gamut mapping is in-gamut & continuous | `test/gamut.test.ts` |
| Error falls as grid grows | `test/validate.test.ts` |

Matrices are **derived** from published chromaticities and white points, not transcribed. Deriving removes a class of silent typo bugs.

---

## API sketch

```ts
import {
  sampleLut, applyLut, goldenSet, validateLut, checkBudget, BUDGETS,
  writeCube, readCube, deltaE2000, rgbToLab, transform, demoLook,
} from "@chromatic/color-core";

const lut = sampleLut(demoLook, 33);                 // N^3 grid, red-fastest
const report = validateLut(lut, demoLook, goldenSet(12, 1337));
const gate = checkBudget(report, BUDGETS.cinema);    // { pass, failures, checks }

writeCube(lut, { title: "my look", provenance: { grid: 33 } });
```

### Modules

| File | Responsibility |
|---|---|
| `math.ts` | `Vec3`, `Mat3`, invert/multiply, `mulberry32` (deterministic PRNG) |
| `transfer.ts` | sRGB piecewise, pure gamma, ACEScct |
| `spaces.ts` | primaries → matrices, Bradford adaptation, `transform`, CIELAB |
| `ciede2000.ts` | ΔE00 (+ ΔE76 for diagnostics only) |
| `lut.ts` | sample / interpolate / apply, hue-preserving gamut map |
| `cube.ts` | `.cube` read/write |
| `validate.ts` | golden set, report, budgets, CSV |
| `demo-look.ts` | reference non-linear transform used by tests and the CLI |

---

## Two things worth knowing

### 1. `max ΔE` is not a gate

`max` is dominated by a handful of colours sitting on the **gamut-boundary kink** (where the map switches from identity to chroma-reduction). Reseeding the golden set moves `max` by 5x+ while mean/p95 barely move. So the budgets gate on **mean, p95 and p99**; `max` is reported as a diagnostic.

> A gate that flips depending on the sample set is not a gate.

### 2. Tetrahedral is not always lower *mean* ΔE

On a non-smooth, gamut-kinked transform, trilinear can have a marginally lower *mean* ΔE. Tetrahedral is chosen for the properties that actually matter:

- **exact on grid nodes** (trilinear is not);
- **no hue cast on greys** (trilinear drifts — measured 3.9e-3);
- **convention fidelity**: Resolve/Flame apply 3D LUTs tetrahedrally, so preview matches export.

The test suite therefore asserts those properties, and *reports* the ΔE comparison rather than claiming one always wins.

---

## Findings this package produced

En route, the harness caught **two bugs in this very package** (both now fixed and covered by regression tests) — which is the point of having a metric:

1. **Sub-black collapse.** `gamutMap` reduced chroma only. For a colour whose *lightness* fell below 0 (which a contrast/toe operation readily produces), no chroma was in gamut, so the colour collapsed to pure black — a ΔE≈17 discontinuity. Fixed by clipping lightness to [0,100] *before* reducing chroma.
2. **Broken neutral-axis test.** The first version of that test used a *separable* transform (a per-axis gamma), which trilinear reproduces exactly — so it silently passed for both interpolants and proved nothing. Fixed by using a non-separable term `(g−b)²`.

And it confirmed, in the shipped artifact, the defects in the application pipeline:

- the preview/apply path used **nearest-neighbour**, so previews never matched the exported LUT;
- every generated LUT was passed through a **3×3×3 box blur** (`smoothLUT`) that masks banding by corrupting the transform;
- there was **no ΔE metric at all**.

See `chromatic-findings-01.md` and `chromatic-findings-02.md`.
