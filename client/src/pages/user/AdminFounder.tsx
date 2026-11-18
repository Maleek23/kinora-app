import { useEffect, useState } from "react";
import { ShieldCheck, LogOut } from "lucide-react";

/**
 * Founder-only admin: the emailed code that opens admin, the founder
 * overview (accounts, plans, money in) and governance (who is admin, warnings,
 * and the audit log of every admin request). The server enforces all of it.
 */

type Step = { required: boolean; ok: boolean; until: string | null };

export function useStepUp() {
  const [s, setS] = useState<Step | null>(null);
  const load = () => fetch("/api/admin/stepup", { credentials: "include" }).then(r => (r.ok ? r.json() : null)).then(setS).catch(() => setS(null));
  useEffect(() => { load(); }, []);
  return { step: s, reload: load };
}

export function AdminStepUp({ onDone }: { onDone: () => void }) {
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const post = async (path: string, body?: unknown) => {
    const r = await fetch(path, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    return { ok: r.ok, body: await r.json().catch(() => ({})) };
  };
  return (
    <div className="max-w-md space-y-4" data-testid="admin-stepup">
      <p className="k-eyebrow">Admin · founder only</p>
      <h2 className="k-title">Confirm it's you</h2>
      <p className="k-lede">Admin opens with a 6-digit code sent to your admin email. It proves the inbox is yours and keeps admin closed if your password ever leaks. Admin then stays open for 12 hours on this device.</p>
      {!sent ? (
        <button type="button" className="k-btn" disabled={busy} data-testid="admin-stepup-send"
          onClick={async () => { setBusy(true); setMsg(null); const r = await post("/api/admin/stepup/send"); setBusy(false); if (r.ok) setSent(true); else setMsg(r.body?.error ?? "Couldn't send the code."); }}>
          <ShieldCheck className="h-4 w-4" aria-hidden /> Email me a code
        </button>
      ) : (
        <form className="flex flex-wrap items-center gap-2" onSubmit={async e => {
          e.preventDefault(); setBusy(true); setMsg(null);
          const r = await post("/api/admin/stepup/verify", { code });
          setBusy(false);
          if (r.ok) onDone(); else setMsg(r.body?.error ?? "That code didn't work.");
        }}>
          <label className="sr-only" htmlFor="admin-code">6-digit code</label>
          <input id="admin-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ""))}
            className="k-input" style={{ width: 140, letterSpacing: "0.3em", fontSize: 20 }} placeholder="000000" data-testid="admin-stepup-code" />
          <button type="submit" className="k-btn" disabled={busy || code.length !== 6}>Open admin</button>
          <button type="button" className="k-btn-line" onClick={() => { setSent(false); setCode(""); }}>Send a new code</button>
        </form>
      )}
      {msg && <p role="alert" className="k-lede" style={{ color: "#c0392b" }}>{msg}</p>}
    </div>
  );
}

type Overview = {
  accounts: { total: number; new30: number; new7: number; byTier: Record<string, number>; subscribed: number };
  money: { thisMonthCents: number; lastMonthCents: number; paymentsThisMonth: number };
  trialDays: number;
};
const usd = (c: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(c / 100);

export function AdminOverview() {
  const [o, setO] = useState<Overview | null>(null);
  useEffect(() => { fetch("/api/admin/overview", { credentials: "include" }).then(r => (r.ok ? r.json() : null)).then(setO).catch(() => setO(null)); }, []);
  if (!o) return null;
  const t = o.accounts.byTier;
  return (
    <section aria-labelledby="admin-founder" className="space-y-3" data-testid="admin-overview">
      <h3 id="admin-founder" className="k-section-title">Founder overview</h3>
      <div className="k-stat-grid">
        <div className="k-stat"><b>{o.accounts.total}</b><span>accounts</span></div>
        <div className="k-stat"><b>{o.accounts.new7}</b><span>new in 7 days</span></div>
        <div className="k-stat"><b>{o.accounts.new30}</b><span>new in 30 days</span></div>
        <div className="k-stat"><b>{t.free ?? 0} · {t.plus ?? 0} · {t.pro ?? 0}</b><span>Free · Plus · Pro</span></div>
        <div className="k-stat"><b>{o.accounts.subscribed}</b><span>with a subscription (incl. trials)</span></div>
        <div className="k-stat"><b>{usd(o.money.thisMonthCents)}</b><span>money in this month ({o.money.paymentsThisMonth} payments)</span></div>
        <div className="k-stat"><b>{usd(o.money.lastMonthCents)}</b><span>money in last month</span></div>
        <div className="k-stat"><b>{o.trialDays ? `${o.trialDays} days` : "Off"}</b><span>yearly trial</span></div>
      </div>
    </section>
  );
}

type Gov = {
  admins: { email: string; registered: boolean }[];
  stepup: { required: boolean; hoursOpen: number };
  warnings: string[];
  audit: { at: string; email: string | null; method: string; path: string; status: number }[];
};

export function AdminGovernance({ onSignOutAdmin }: { onSignOutAdmin: () => void }) {
  const [g, setG] = useState<Gov | null>(null);
  useEffect(() => { fetch("/api/admin/governance", { credentials: "include" }).then(r => (r.ok ? r.json() : null)).then(setG).catch(() => setG(null)); }, []);
  if (!g) return null;
  return (
    <section aria-labelledby="admin-gov" className="space-y-3" data-testid="admin-governance">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id="admin-gov" className="k-section-title">Governance</h3>
        <button type="button" className="k-btn-line" onClick={async () => { await fetch("/api/admin/stepup/end", { method: "POST", credentials: "include" }); onSignOutAdmin(); }}>
          <LogOut className="h-4 w-4" aria-hidden /> Close admin on this device
        </button>
      </div>
      {g.warnings.length > 0 ? (
        <ul className="space-y-1.5" data-testid="admin-warnings">
          {g.warnings.map(w => <li key={w} className="k-lede" style={{ color: "#b3541e" }}>⚠ {w}</li>)}
        </ul>
      ) : <p className="k-lede">No warnings: admin is founder-only, the emailed code is on, and every admin request is logged.</p>}
      <p className="k-lede">
        Admins (set by the server's <code>ADMIN_EMAILS</code>, never from the app): {g.admins.map(a => `${a.email}${a.registered ? "" : " (not registered)"}`).join(", ") || "none"}.
        {" "}Second check: {g.stepup.required ? `on, admin stays open ${g.stepup.hoursOpen} h` : "off"}.
      </p>
      <div className="k-table-wrap">
        <table className="k-table" data-testid="admin-audit">
          <caption className="sr-only">Admin requests, newest first</caption>
          <thead><tr><th scope="col">When (your time)</th><th scope="col">Who</th><th scope="col">Request</th><th scope="col">Result</th></tr></thead>
          <tbody>
            {g.audit.map((r, i) => (
              <tr key={i}>
                <th scope="row" style={{ fontWeight: 400 }}>{new Date(r.at).toLocaleString()}</th>
                <td>{r.email ?? "signed out"}</td>
                <td><code>{r.method} {r.path}</code></td>
                <td style={{ color: r.status >= 400 ? "#b3541e" : undefined }}>{r.status === 200 ? "OK" : r.status === 428 ? "Needed code" : r.status === 403 ? "Refused" : r.status === 401 ? "Not signed in" : r.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="home2-note">The log keeps every admin request (newest 100 shown) and can't be edited or cleared from the app.</p>
    </section>
  );
}

type Account = { id: number; email: string; handle: string | null; plan: string; admin: boolean; paidVia: string; planEnds: string | null; joined: string; exports: number };

/** Every account: who they are, their plan and how it's paid, with a CSV download. */
export function AdminAccounts() {
  const [rows, setRows] = useState<Account[] | null>(null);
  const [q, setQ] = useState("");
  useEffect(() => { fetch("/api/admin/accounts", { credentials: "include" }).then(r => (r.ok ? r.json() : null)).then(b => setRows(b?.accounts ?? null)).catch(() => setRows(null)); }, []);
  if (!rows) return null;
  const needle = q.trim().toLowerCase();
  const shown = needle ? rows.filter(r => r.email.toLowerCase().includes(needle) || (r.handle ?? "").includes(needle.replace(/^@/, ""))) : rows;
  const day = (s: string | null) => (s ? new Date(s).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "");
  return (
    <section aria-labelledby="admin-accounts" className="space-y-3" data-testid="admin-accounts">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id="admin-accounts" className="k-section-title">Accounts ({rows.length})</h3>
        <a className="k-btn-line" href="/api/admin/accounts.csv" download data-testid="admin-accounts-csv">Download CSV</a>
      </div>
      <input type="search" className="w-full max-w-sm rounded border border-border bg-background px-2 py-1" placeholder="Search email or @handle" value={q} onChange={e => setQ(e.target.value)} aria-label="Search accounts" />
      <div className="overflow-x-auto">
        <table className="k-table w-full text-sm">
          <thead><tr><th scope="col">Email</th><th scope="col">Handle</th><th scope="col">Plan</th><th scope="col">Paid via</th><th scope="col">Plan ends</th><th scope="col">Joined</th><th scope="col">Exports</th></tr></thead>
          <tbody>
            {shown.map(r => (
              <tr key={r.id}>
                <td>{r.email}{r.admin ? " · admin" : ""}</td>
                <td>{r.handle ? <a href={`/u/${r.handle}`}>@{r.handle}</a> : ""}</td>
                <td>{r.plan[0].toUpperCase() + r.plan.slice(1)}</td>
                <td>{r.paidVia}</td>
                <td>{day(r.planEnds)}</td>
                <td>{day(r.joined)}</td>
                <td>{r.exports}</td>
              </tr>
            ))}
            {shown.length === 0 && <tr><td colSpan={7} className="k-lede">No accounts match.</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}
