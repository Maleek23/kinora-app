import { useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageShell } from "@/components/layout/PageShell";
import { Clapperboard, Copy, Check, ArrowRight, Wand2 } from "lucide-react";
import { Link } from "wouter";
import { EDITOR_TARGETS, EDITOR_WORKFLOWS } from "@shared/resolve-workflows";

function CopyLine({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          /* ignore */
        }
      }}
    >
      {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
      {copied ? "Copied" : "Copy"}
    </button>
  );
}

export default function Workflows() {
  const [active, setActive] = useState(EDITOR_WORKFLOWS[0]?.id ?? "");

  return (
    <PageShell
      icon={<Clapperboard className="w-7 h-7 text-primary" />}
      title="Editor guides"
      subtitle="Take a Kinora look from Look Lab or Develop into DaVinci Resolve, Premiere Pro, Final Cut Pro, After Effects, Avid, or CapCut — with step-by-step setup for each."
      width="lg"
      actions={
        <Link href="/studio">
          <Button className="bg-primary text-primary-foreground">
            Match a look <ArrowRight className="w-4 h-4 ml-2" />
          </Button>
        </Link>
      }
    >
      {/* Workflow picker */}
      <div className="flex flex-wrap gap-2 justify-center mb-8">
        {EDITOR_WORKFLOWS.map((w) => (
          <button
            key={w.id}
            type="button"
            onClick={() => setActive(w.id)}
            className={`text-sm px-4 py-2 rounded-full border transition-colors ${
              active === w.id
                ? "border-primary bg-primary/10 text-foreground"
                : "border-border text-muted-foreground hover:text-foreground"
            }`}
          >
            {w.name}
          </button>
        ))}
      </div>

      {/* Workflow detail */}
      {EDITOR_WORKFLOWS.filter((w) => w.id === active).map((w) => (
        <Card key={w.id} className="mb-10 bg-card">
          <CardContent className="p-6 space-y-4">
            <div>
              <h2 className="text-xl font-semibold">{w.name}</h2>
              <p className="text-sm text-muted-foreground">{w.description}</p>
            </div>
            <ol className="space-y-3">
              {w.steps.map((s, i) => (
                <li key={s.label} className="flex items-start gap-3 text-sm">
                  <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-primary/10 text-primary font-semibold text-xs shrink-0 mt-0.5">
                    {i + 1}
                  </span>
                  <span>
                    <span className="font-medium">{s.label}</span>
                    <span className="text-muted-foreground"> — {s.detail}</span>
                  </span>
                </li>
              ))}
            </ol>
            <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
              <Badge variant="outline">Pages: {w.pages.join(" → ")}</Badge>
              <Badge variant="outline">Outputs: {w.outputs.join(", ")}</Badge>
            </div>
          </CardContent>
        </Card>
      ))}

      {/* Resolve colour management: which LUT for which kind of project */}
      <section id="resolve-colour-management" aria-labelledby="resolve-cm-h" className="mb-10" data-testid="guide-resolve-cm">
        <h2 id="resolve-cm-h" className="text-lg font-semibold mb-2">Resolve colour management</h2>
        <p className="text-sm text-muted-foreground mb-4">
          Kinora makes two kinds of log LUT for DaVinci Resolve (Develop → Export, or a look's menu on the Looks page). Pick by your
          project's <span className="font-medium text-foreground">Project Settings → Color Management → Color science</span>.
          Using the wrong one converts the picture twice.
        </p>
        <div className="grid md:grid-cols-2 gap-5">
          {[
            { title: "Simple project (DaVinci YRGB)", when: "Resolve's default. The easiest choice, and the one to use for DJI D-Log M.",
              steps: ["Color science DaVinci YRGB; timeline and output Rec.709 Gamma 2.4.",
                "Export with Simple project and pick your camera (DJI: \"Rec.709 camera video\", with DJI's own D-Log M to Rec.709 LUT on the node before).",
                "Node 01 balance, node 02 the Kinora LUT, then texture."] },
            { title: "Color managed (DWG)", when: "DaVinci YRGB Color Managed with a DaVinci WG/Intermediate timeline. Best when you mix cameras.",
              steps: ["Automatic color management off, Color processing mode Custom.",
                "Timeline color space DaVinci WG/Intermediate, output Rec.709 Gamma 2.4.",
                "Input DRT None and Output DRT None (older versions: tone mapping None); no gamut mapping.",
                "Set each clip's Input Color Space to its camera (iPhone Log: Apple Log). One Kinora \"Color managed\" LUT then fits every clip.",
                "DJI D-Log M: Resolve has no reliable input transform for it. Set those clips to DaVinci WG/Intermediate (untouched), put DJI's LUT first, then the Kinora LUT exported for \"DJI D-Log M after DJI's LUT\"."] },
          ].map(c => (
            <Card key={c.title} className="bg-card">
              <CardContent className="p-5 space-y-2">
                <h3 className="font-semibold">{c.title}</h3>
                <p className="text-xs text-muted-foreground">{c.when}</p>
                <ol className="space-y-1.5 text-xs text-muted-foreground list-decimal list-inside">{c.steps.map(t => <li key={t}>{t}</li>)}</ol>
              </CardContent>
            </Card>
          ))}
        </div>
        <p className="text-xs text-muted-foreground mt-3">
          Why tone mapping off: the Kinora look already has its film tone curve, and Resolve's tone mapping would squeeze the highlights again.
          Both routes give the same picture, finished for standard (SDR, 100-nit) Rec.709; they don't add HDR highlight range.
          Wrong LUT? A Simple LUT in a Color Managed project looks far too bright and flat; a Color Managed LUT in a Simple project looks dark and log-like.
          The validation kit's Color Managed test checks your settings.
        </p>
      </section>

      {/* Editor targets */}
      <h2 className="text-lg font-semibold mb-4 flex items-center gap-2">
        <Wand2 className="w-4 h-4 text-primary" /> Apply your LUT per editor
      </h2>
      <div className="grid md:grid-cols-2 gap-5">
        {EDITOR_TARGETS.map((e) => (
          <Card key={e.id} id={`editor-${e.id}`} className="bg-card scroll-mt-24">
            <CardContent className="p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-semibold">{e.name}</h3>
                <div className="flex gap-1">
                  {e.acceptsFormats.map((f) => (
                    <Badge key={f} variant="secondary" className="text-xs px-1.5 py-0">
                      .{f}
                    </Badge>
                  ))}
                </div>
              </div>
              <div className="rounded-md bg-muted/40 p-3">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-xs font-medium">LUT folder</span>
                  <CopyLine text={e.lutFolder} />
                </div>
                <code className="text-xs text-muted-foreground break-all">{e.lutFolder}</code>
              </div>
              <ol className="space-y-1.5 text-xs text-muted-foreground list-decimal list-inside">
                {e.applySteps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
              <ul className="space-y-1 text-xs text-muted-foreground/80 list-disc list-inside">
                {e.notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            </CardContent>
          </Card>
        ))}
      </div>
    </PageShell>
  );
}
