import { useEffect, useState } from "react";

type Comparison =
  | { status: "not_enough_data"; needExposures: number; needConversions: number }
  | { status: "ok"; lift: number; z: number; pValue: number; significant: boolean; winner: "variant" | "control" | null };
interface VariantRow { variant: string; isDefault: boolean; exposures: number; conversions: number; rate: number; comparison: Comparison | null }
interface Experiment { id: string; title: string; hypothesis: string; conversion: string; active: boolean; variants: VariantRow[] }

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const CONVERSION: Record<string, string> = { open_kinora_click: "Develop click", checkout_start: "Checkout start", waitlist_signup: "Waitlist sign-up", purchase_complete: "Purchase" };

function verdict(c: Comparison | null): string {
  if (!c) return "Control";
  if (c.status === "not_enough_data") {
    const need = [c.needExposures ? `${c.needExposures} more visitors` : "", c.needConversions ? `${c.needConversions} more conversions` : ""].filter(Boolean).join(" and ");
    return `Not enough data yet (each version needs ${need})`;
  }
  const lift = `${c.lift >= 0 ? "+" : ""}${(c.lift * 100).toFixed(1)}% vs control`;
  const p = c.pValue < 0.001 ? "p < 0.001" : `p = ${c.pValue.toFixed(3)}`;
  if (!c.significant) return `${lift}, not significant yet (${p})`;
  return `${lift}, ${c.winner === "variant" ? "this version wins" : "control wins"} (${p})`;
}

/**
 * Admin: A/B experiments (shared/experiments.ts). Per version: browsers
 * shown it, how many then converted, the rate, and a two-proportion z-test
 * against the default version, with a "not enough data yet" guard.
 */
export function AdminExperiments() {
  const [data, setData] = useState<Experiment[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    fetch("/api/admin/experiments", { credentials: "include" })
      .then(async r => { if (r.ok) setData((await r.json()).experiments); else setError(r.status === 404 ? "Experiments need Kinora's server. Open the live site to see them." : `Couldn't load experiments (${r.status}).`); })
      .catch(() => setError("No connection to the server."));
  }, []);

  return (
    <section aria-labelledby="admin-experiments" className="space-y-3" data-testid="admin-experiments">
      <h3 id="admin-experiments" className="k-section-title">A/B experiments</h3>
      <p className="home2-note">
        Turn one on with the server's <code>EXPERIMENTS</code> setting (comma-separated ids). Visitors who ask not to be tracked always see the default version and aren't counted.
        Decide how many visitors you need before you start, and read the result once.
      </p>
      {error && <p className="home2-note" role="alert">{error}</p>}
      {data?.map(e => (
        <div key={e.id} className="space-y-2" data-testid={`admin-exp-${e.id}`}>
          <p><b>{e.title}</b> · <span className="kf-mono">{e.id}</span> · {e.active ? "On" : "Off"} · counts a {CONVERSION[e.conversion] ?? e.conversion}</p>
          <p className="home2-note">{e.hypothesis}</p>
          <div className="k-table-wrap">
            <table className="k-table">
              <caption className="sr-only">{e.title}: results per version</caption>
              <thead><tr><th scope="col">Version</th><th scope="col">Shown to</th><th scope="col">Converted</th><th scope="col">Rate</th><th scope="col">Result</th></tr></thead>
              <tbody>
                {e.variants.map(v => (
                  <tr key={v.variant}>
                    <th scope="row" style={{ fontWeight: 400 }}>{v.variant}{v.isDefault ? " (default)" : ""}</th>
                    <td>{v.exposures}</td><td>{v.conversions}</td><td>{v.exposures ? pct(v.rate) : "–"}</td>
                    <td data-testid={`admin-exp-${e.id}-${v.variant}-verdict`}>{verdict(v.comparison)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </section>
  );
}
