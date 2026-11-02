import { Link } from 'wouter';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ChevronDown } from 'lucide-react';

// Two grades of the same real frame (verified: identical content, different
// grade). The wipe illustrates the transformation a reference supplies - it is
// NOT a render of this app's output, so nothing here claims to be one.
import sourceImage from '@assets/stock_images/cinematic_film_scene_3b85db8f.jpg';
import gradedImage from '@assets/stock_images/cinematic_film_scene_1a3fcc2b.jpg';

/**
 * Direction A hero: the argument on the left, the evidence on the right.
 *
 * The metrics strip is measured output from packages/color-core. The first two
 * values are asserted by tests in that package (test/interp.test.ts,
 * test/ciede2000.test.ts); the third is the budget constant validate.ts
 * enforces for the broadcast tier, not a measurement of this build.
 */
const METRICS = [
  {
    v: '34/34',
    u: 'CIEDE2000 reference pairs',
    d: 'Sharma et al. matched within 1e-4',
    pass: true,
  },
  {
    v: '0.0000',
    u: 'Neutral-axis cast',
    d: 'tetrahedral, against 3.9e-3 for trilinear',
    pass: true,
  },
  {
    v: '0.30',
    u: 'Mean \u0394E\u2080\u2080 ceiling',
    d: 'the budget validate.ts enforces for broadcast',
    pass: false,
  },
] as const;

export function HeroSection() {
  const [pos, setPos] = useState(55);

  const scrollToScience = () => {
    const scienceSection = document.querySelector('[data-section="six-stage"]');
    if (scienceSection) {
      scienceSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <section className="relative overflow-hidden pt-14 pb-16 lg:pt-20 lg:pb-20">

      <div className="container relative z-10 mx-auto px-4">
        <div className="grid items-center gap-12 lg:grid-cols-2 lg:gap-16">
          {/* ---------------- left: the argument ---------------- */}
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary/[0.06] px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.14em] text-primary">
              <span className="h-1.5 w-1.5 rounded-full bg-primary" />
              CIE 1976 &middot; &Delta;E2000 verified
            </span>

            <h1 className="mt-5 text-4xl font-bold leading-[1.06] tracking-tight text-balance md:text-5xl lg:text-[52px]">
              Extract the grade,
              <br />
              <span>not the guesswork.</span>
            </h1>

            <p className="mt-5 max-w-[52ch] text-lg text-muted-foreground">
              Take any reference frame and get a real LUT back &mdash; built on a
              colour engine verified against the CIE reference data, then
              exported in the format your suite already reads.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Button
                size="lg"
                className="border-0 bg-primary text-primary-foreground shadow-lg shadow-primary/20 transition-shadow hover:shadow-xl"
                data-testid="button-get-started"
                asChild
              >
                <Link href="/auth">Start free &mdash; 3 LUTs a month</Link>
              </Button>
              <Button
                size="lg"
                variant="outline"
                data-testid="button-see-science"
                onClick={scrollToScience}
              >
                <ChevronDown className="mr-2 h-4 w-4" />
                See the science
              </Button>
            </div>

            {/* Capability, not vanity. This used to read "10K+ Colorists" and
                "1.2M Color Points" - unverifiable, and at odds with a product
                whose pitch is "reports, not claims". */}
            <dl className="mt-9 flex flex-wrap gap-x-8 gap-y-4 border-t border-border pt-6">
              <div>
                <dt className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">Basis</dt>
                <dd className="mt-1 font-mono text-sm text-foreground">CIE &Delta;E2000</dd>
              </div>
              <div>
                <dt className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">Max grid</dt>
                <dd className="mt-1 font-mono text-sm text-foreground">65&sup3;</dd>
              </div>
              <div>
                <dt className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">Export</dt>
                <dd className="mt-1 font-mono text-sm text-foreground">
                  .cube &middot; .3dl &middot; .lut &middot; .look &middot; .xmp &middot; .dctl
                </dd>
              </div>
            </dl>
          </div>

          {/* ---------------- right: the evidence ---------------- */}
          <div>
            <div className="relative aspect-[1280/717] select-none overflow-hidden rounded-2xl border border-border shadow-xl shadow-black/20 dark:shadow-2xl dark:shadow-black/60">
              {/* graded frame, full bleed */}
              <img
                src={gradedImage}
                alt="The same frame in a reference grade"
                width={1280}
                height={717}
                className="absolute inset-0 h-full w-full object-cover"
                draggable={false}
              />
              {/* source frame, clipped to the left of the wipe */}
              <img
                src={sourceImage}
                alt="Original reference frame"
                width={1280}
                height={717}
                className="absolute inset-0 h-full w-full object-cover"
                style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}
                draggable={false}
              />

              {/* the wipe */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute bottom-0 top-0 w-0.5 bg-white/90 shadow-[0_0_14px_rgba(0,0,0,0.7)]"
                style={{ left: `${pos}%` }}
              >
                <div className="absolute left-1/2 top-1/2 h-10 w-10 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-xl" />
              </div>

              <span className="pointer-events-none absolute left-4 top-4 rounded-md border border-white/10 bg-black/60 px-3 py-1.5 text-xs font-medium text-white">
                Source
              </span>
              <span className="pointer-events-none absolute right-4 top-4 rounded-md border border-white/10 bg-black/60 px-3 py-1.5 text-xs font-medium text-white">
                Reference grade
              </span>

              {/* Native range input laid over the plate: pointer drag, click to
                  seek and full keyboard control for free, and the only part of
                  this that assistive tech sees. Everything above is aria-hidden
                  decoration driven by its value. */}
              <input
                type="range"
                min={0}
                max={100}
                value={pos}
                onChange={(e) => setPos(Number(e.target.value))}
                aria-label="Compare the source frame with the graded result"
                className="absolute inset-0 z-10 h-full w-full cursor-ew-resize opacity-0"
              />
            </div>

            <p className="mt-3 text-center font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
              Drag the handle, or use arrow keys
            </p>
          </div>
        </div>

        {/* ---------------- evidence strip ---------------- */}
        <div className="mt-14 grid gap-3 sm:grid-cols-3">
          {METRICS.map((m) => (
            <div
              key={m.u}
              className="rounded-xl border border-border bg-card/60 px-4 py-3"
            >
              <div className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-muted-foreground">
                {m.u}
              </div>
              <div
                className={`mt-1.5 font-mono text-2xl font-semibold leading-none ${
                  m.pass ? 'text-emerald-600 dark:text-emerald-400' : 'text-foreground'
                }`}
              >
                {m.v}
              </div>
              <div className="mt-1.5 text-[11.5px] text-muted-foreground">{m.d}</div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
