import { useEffect } from "react";
import { Link } from "wouter";
import { ArrowRight, BookOpen, Download, FlaskConical, HelpCircle, Layers, Wand2 } from "lucide-react";
import { Footer } from "@/components/layout/Footer";

const LINKS = [
  { href: "/help", icon: HelpCircle, title: "Help centre", body: "Short answers: Resolve Simple vs Color managed, DJI D-Log M, Apple Log, billing and refunds." },
  { href: "/resources/install-luts", icon: Download, title: "Install LUTs", body: "Step by step for DaVinci Resolve, CapCut, Premiere Pro, Final Cut Pro and Photoshop." },
  { href: "/guides", icon: BookOpen, title: "Editor guides", body: "Where the look goes in each editor's node tree or effect stack, with ready-made recipes." },
  { href: "/guides?tab=learn", icon: Layers, title: "Learn", body: "Background reading: how a look is made, LUT formats and installs." },
  { href: "/technical", icon: FlaskConical, title: "Technical notes", body: "How the engine models film: exposure, development, print, grain, halation, and how exports are checked." },
  { href: "/look-lab", icon: Wand2, title: "Look Lab", body: "Build a look from reference stills or clips, try it on your photos, then export it as a LUT." },
];

/**
 * Resources (/resources): one page that points to every guide, plus what the
 * validation kit is and how it's used.
 */
export default function Resources() {
  useEffect(() => {
    const prev = document.title;
    document.title = "Resources · Kinora";
    return () => { document.title = prev; };
  }, []);

  return (
    <div className="min-h-screen bg-background">
      <main className="container mx-auto max-w-3xl px-4 py-12" data-testid="resources-page">
        <div className="k-page-head">
          <p className="k-eyebrow">Kinora · resources</p>
          <h1 className="k-title">Guides and references</h1>
          <p className="k-lede">Everything that helps you get a Kinora look into your editor and trust what it does.</p>
        </div>

        <ul className="grid gap-3 sm:grid-cols-2" data-testid="resources-links">
          {LINKS.map(l => (
            <li key={l.href}>
              <Link href={l.href} className="group flex h-full gap-3 rounded-[var(--radius-card)] border border-border bg-card p-4 transition-colors hover:border-foreground/40" data-testid={`resources-${l.href.replace(/[^a-z]+/g, "-").replace(/^-|-$/g, "")}`}>
                <l.icon className="mt-0.5 h-5 w-5 shrink-0 text-[var(--k-safelight)]" aria-hidden />
                <span className="min-w-0">
                  <b className="flex items-center gap-1 text-sm font-medium">{l.title}<ArrowRight className="h-3.5 w-3.5 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden /></b>
                  <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">{l.body}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>

        <section className="mt-10 space-y-3 border-t border-border pt-6" aria-labelledby="kit-title" data-testid="resources-validation-kit">
          <p className="k-eyebrow">Validation kit</p>
          <h2 id="kit-title" className="k-section-title text-lg">Check that your editor applies a LUT the way Kinora does</h2>
          <div className="space-y-2 text-sm leading-relaxed text-muted-foreground [&_a]:underline [&_strong]:font-medium [&_strong]:text-foreground">
            <p>
              A LUT is only as good as the app that applies it. The validation kit is how we check that: a test chart rendered by
              Kinora's engine, Kinora LUTs baked from the same engine, and the result each chart should give through each LUT.
            </p>
            <ul className="list-disc space-y-1 pl-5">
              <li><strong>The chart:</strong> 1920 × 1080 with a 21-step grey ramp, 24 colour-checker patches, 12 skin tones from very light to very deep, 24 hues and three smooth gradients for banding. It comes in Rec.709 and in log encodings for the Resolve LUTs, including a Color managed (DWG) test.</li>
              <li><strong>The test:</strong> put the chart through the LUT in your app (Resolve, CapCut or the iPhone), export a still, and measure all 81 patches against the expected result.</li>
              <li><strong>Pass mark:</strong> a mean ΔE00 of 1 or less, with no patch above 3. ΔE00 under 1 is invisible to the eye.</li>
              <li><strong>When it fails,</strong> the measurement names the likely cause: the LUT missing or at partial strength, video vs full levels, a gamma mismatch, a colour cast, or a Resolve project set up the wrong way.</li>
            </ul>
            <p>
              The method and our own results are on the <Link href="/technical#export">Technical</Link> page. The kit isn't a public
              download yet; if you'd like to run it on your setup, ask through <Link href="/help#contact">Help</Link>.
            </p>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
