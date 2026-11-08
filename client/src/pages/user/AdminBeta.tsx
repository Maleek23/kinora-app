import { useCallback, useEffect, useState } from "react";
import { Copy, Download, Loader2, Send } from "lucide-react";

type Status = "none" | "ready" | "emailed" | "used" | "expired";
interface Row { email: string; device: string; handle: string | null; joined: string; status: Status; invitedAt: string | null; expiresAt: string | null; emailedAt: string | null; usedAt: string | null; link: string | null }
interface BetaData { emailEnabled: boolean; inviteDays: number; members: number; feedbackCount: number; waitlist: Row[] }
interface Fb { id: number; email: string | null; message: string; page: string | null; createdAt: string; hasScreenshot: boolean }

const DEVICE: Record<string, string> = { iphone: "iPhone", dji: "DJI", other: "Other" };
const STATUS: Record<Status, string> = { none: "Not invited", ready: "Invite ready to send", emailed: "Invite emailed", used: "Joined", expired: "Invite expired" };
const day = (s: string | null) => (s ? new Date(s).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "");

/**
 * Admin: beta onboarding. Invite people from the waitlist (a single-use link
 * with an expiry; emailed when Resend is set up, otherwise copy it and send
 * it yourself), export invites, and read in-app feedback.
 */
export function AdminBeta() {
  const [data, setData] = useState<BetaData | null>(null);
  const [fb, setFb] = useState<Fb[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [a, b] = await Promise.all([fetch("/api/admin/beta", { credentials: "include" }), fetch("/api/admin/feedback", { credentials: "include" })]);
      if (!a.ok) { setError(a.status === 404 ? "Invites need Kinora's server. Open the live site to send them." : `Couldn't load the beta list (${a.status}).`); return; }
      setData(await a.json());
      if (b.ok) setFb((await b.json()).feedback);
    } catch { setError("No connection to the server."); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const invite = async (email: string) => {
    setBusy(email); setNotice(null);
    try {
      const r = await fetch("/api/admin/invites", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }) });
      const body = await r.json().catch(() => ({}));
      if (r.ok) {
        setNotice(body.emailed ? `Invite emailed to ${email}.` : `Invite ready for ${email}. Email isn't set up, so copy the link and send it yourself.`);
        await load();
      } else setNotice(body.error || "Couldn't make the invite.");
    } catch { setNotice("No connection to the server."); }
    setBusy(null);
  };

  const copy = async (link: string) => {
    try { await navigator.clipboard.writeText(link); setNotice("Link copied."); } catch { setNotice(link); }
  };

  if (error) return <p className="k-lede" data-testid="admin-beta-error">{error}</p>;
  if (!data) return <p className="k-lede" role="status">Loading the beta list…</p>;

  return (
    <div className="space-y-8" data-testid="admin-beta">
      <section aria-labelledby="admin-invites" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 id="admin-invites" className="k-section-title">Beta invites</h3>
          <a className="k-btn-line" href="/api/admin/invites.csv" download data-testid="admin-csv-invites"><Download className="h-4 w-4" aria-hidden /> Invites CSV</a>
        </div>
        <p className="home2-note">
          Each invite is a single-use link that works for {data.inviteDays} days and turns beta on for the account that uses it.
          {data.emailEnabled ? " Invites are emailed through Resend." : " Email isn't set up (no RESEND_API_KEY), so copy each link and send it yourself."}
          {" "}{data.members} in the beta so far.
        </p>
        {notice && <p role="status" className="text-sm break-all" data-testid="admin-invite-notice">{notice}</p>}
        {data.waitlist.length === 0 ? (
          <p className="home2-note">No one on the waitlist yet. Sign-ups from the landing page appear here.</p>
        ) : (
          <div className="k-table-wrap">
            <table className="k-table" data-testid="admin-invite-table">
              <caption className="sr-only">Waitlist with invite status, newest first</caption>
              <thead><tr><th scope="col">Email</th><th scope="col">Shoots on</th><th scope="col">Joined list</th><th scope="col">Status</th><th scope="col">Invite</th></tr></thead>
              <tbody>
                {data.waitlist.map(r => (
                  <tr key={r.email} data-testid={`admin-invite-row-${r.email}`}>
                    <th scope="row" style={{ fontWeight: 400 }}>{r.email}{r.handle ? <span className="text-muted-foreground"> {r.handle}</span> : null}</th>
                    <td>{DEVICE[r.device] ?? r.device}</td>
                    <td>{day(r.joined)}</td>
                    <td data-testid={`admin-invite-status-${r.email}`}>{STATUS[r.status]}{r.status === "used" ? ` ${day(r.usedAt)}` : r.expiresAt && (r.status === "ready" || r.status === "emailed") ? ` · until ${day(r.expiresAt)}` : ""}</td>
                    <td>
                      <span className="inline-flex flex-wrap justify-end gap-2">
                        {r.link && <button type="button" className="k-btn-line" style={{ minHeight: 36, padding: "0 12px" }} onClick={() => copy(r.link!)} data-testid={`admin-copy-${r.email}`}><Copy className="h-4 w-4" aria-hidden /> Copy link</button>}
                        {r.status !== "used" && (
                          <button type="button" className="k-btn" style={{ minHeight: 36, padding: "0 12px" }} disabled={busy !== null} onClick={() => invite(r.email)} data-testid={`admin-invite-${r.email}`}>
                            {busy === r.email ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />}
                            {r.status === "none" ? "Invite" : "New invite"}
                          </button>
                        )}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="admin-feedback" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 id="admin-feedback" className="k-section-title">Feedback · {data.feedbackCount}</h3>
          <a className="k-btn-line" href="/api/admin/feedback.csv" download data-testid="admin-csv-feedback"><Download className="h-4 w-4" aria-hidden /> Feedback CSV</a>
        </div>
        {!fb?.length ? (
          <p className="home2-note">No feedback yet. Beta testers send it from their Home page.</p>
        ) : (
          <ul className="grid gap-2" data-testid="admin-feedback-list">
            {fb.slice(0, 100).map(f => (
              <li key={f.id} className="rounded-[var(--radius-card)] border border-border bg-card p-3 text-sm">
                <p className="whitespace-pre-wrap">{f.message}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {f.email ?? "unknown"} · {new Date(f.createdAt).toLocaleString("en-GB")}{f.page ? ` · ${f.page}` : ""}
                  {f.hasScreenshot && <> · <a className="underline" href={`/api/admin/feedback/${f.id}/screenshot`} target="_blank" rel="noreferrer">Screenshot</a></>}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
