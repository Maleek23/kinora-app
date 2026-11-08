import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Check } from "lucide-react";
import { BETA_STEPS, type BetaStep } from "@shared/schema";
import { queryClient } from "@/lib/queryClient";
import { FeedbackButton } from "./FeedbackDialog";

const STEPS: Record<BetaStep, { title: string; hint: string; href?: string }> = {
  develop_photo: { title: "Develop a photo", hint: "Open one of your shots in Develop and pick a look.", href: "/lab" },
  print_lab: { title: "Try Print Lab", hint: "In Develop, open Grade → Print and change the negative or the print.", href: "/lab" },
  export_lut: { title: "Export a LUT", hint: "Export → Cube LUT, or the LUT for DaVinci Resolve.", href: "/lab" },
  recipe_card: { title: "Make a recipe card", hint: "Save a look's recipe card from Looks or Develop.", href: "/looks" },
  feedback: { title: "Send feedback", hint: "One note on what felt wrong or what you'd like next." },
};

/**
 * Beta first-run checklist on the Home desk. Steps tick themselves as you do
 * them (and can be ticked by hand); ticks are stored on your account.
 */
export function FirstRunChecklist() {
  const { data } = useQuery<{ beta: boolean; steps: BetaStep[] } | null>({
    queryKey: ["/api/beta/me"],
    queryFn: async () => { try { const r = await fetch("/api/beta/me", { credentials: "include" }); return r.ok ? r.json() : null; } catch { return null; } },
  });
  if (!data?.beta) return null;
  const done = new Set(data.steps);
  const count = BETA_STEPS.filter(s => done.has(s)).length;

  const toggle = async (step: BetaStep) => {
    const next = !done.has(step);
    queryClient.setQueryData(["/api/beta/me"], { ...data, steps: next ? [...data.steps, step] : data.steps.filter(s => s !== step) });
    try {
      const r = await fetch("/api/beta/steps", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ step, done: next }) });
      if (r.ok) queryClient.setQueryData(["/api/beta/me"], await r.json());
    } catch { void queryClient.invalidateQueries({ queryKey: ["/api/beta/me"] }); }
  };

  return (
    <section className="home2-section" aria-labelledby="home-beta" data-testid="beta-checklist">
      <div className="home2-section-head">
        <h3 id="home-beta">Beta: your first run · {count} of {BETA_STEPS.length}</h3>
        <FeedbackButton className="home2-link" />
      </div>
      {count === BETA_STEPS.length && <p className="home2-note" data-testid="beta-checklist-done">All five done. Thank you: keep the notes coming.</p>}
      <ol className="grid gap-2" style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {BETA_STEPS.map((step, i) => {
          const s = STEPS[step], on = done.has(step);
          return (
            <li key={step} className="flex items-center gap-3 rounded-[var(--radius-card)] border border-border bg-card px-3 py-2" data-testid={`beta-step-${step}`} data-done={on ? "1" : "0"}>
              <button type="button" role="checkbox" aria-checked={on} aria-label={`${s.title}: ${on ? "done" : "not done"}`} onClick={() => toggle(step)}
                className="-my-1 -ml-2 flex h-11 w-11 shrink-0 items-center justify-center" style={{ minHeight: 44 }}>
                <span className={`flex h-6 w-6 items-center justify-center rounded-full border ${on ? "border-[var(--k-safelight)] bg-[var(--k-safelight)] text-white" : "border-border"}`}>
                  {on ? <Check className="h-3.5 w-3.5" aria-hidden /> : <span className="text-[11px] text-muted-foreground">{i + 1}</span>}
                </span>
              </button>
              <span className="min-w-0 flex-1 py-0.5">
                <b className={`block text-sm font-medium ${on ? "text-muted-foreground line-through" : ""}`}>{s.title}</b>
                <span className="block text-xs text-muted-foreground">{s.hint}</span>
              </span>
              {!on && (s.href
                ? <Link href={s.href} className="home2-link self-center">Start</Link>
                : <FeedbackButton className="home2-link self-center" label="Write" />)}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
