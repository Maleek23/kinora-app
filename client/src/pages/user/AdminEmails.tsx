import { useEffect, useState } from "react";

interface Send { id: number; email: string; template: string; sequence: string; status: string; dueAt: string; sentAt: string | null; error: string | null }
interface Data { transport: string; postalAddress: boolean; cron: boolean; worker: boolean; counts: Record<string, Record<string, number>>; sends: Send[] }

const when = (s: string | null) => (s ? new Date(s).toISOString().slice(0, 16).replace("T", " ") : "–");

/** Admin: sequence emails. How they're sent, counts per email, and the send log (filter by address). */
export function AdminEmails() {
  const [q, setQ] = useState("");
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = (email = "") => {
    fetch(`/api/admin/emails${email ? `?email=${encodeURIComponent(email)}` : ""}`, { credentials: "include" })
      .then(async r => { if (r.ok) { setData(await r.json()); setError(null); } else setError(r.status === 404 ? "Emails need Kinora's server." : `Couldn't load emails (${r.status}).`); })
      .catch(() => setError("No connection to the server."));
  };
  useEffect(() => load(), []);
  return (
    <section aria-labelledby="admin-emails" className="space-y-3" data-testid="admin-emails">
      <h3 id="admin-emails" className="k-section-title">Sequence emails</h3>
      {error && <p className="home2-note" role="alert">{error}</p>}
      {data && (
        <>
          <p className="home2-note">
            {data.transport === "resend" ? "Sending through Resend." : "Not sending: RESEND_API_KEY is unset, so emails are only logged."}{" "}
            {data.postalAddress ? "" : "POSTAL_ADDRESS is unset: real sends wait until it is set. "}
            {data.worker ? "The worker runs every few minutes while the server is awake" : "The in-process worker is off"}{data.cron ? "; the cron route is on." : "; set CRON_SECRET to use a free external cron."}
          </p>
          <div className="k-table-wrap">
            <table className="k-table">
              <caption className="sr-only">Emails by status</caption>
              <thead><tr><th scope="col">Email</th><th scope="col">Waiting</th><th scope="col">Sent</th><th scope="col">Logged only</th><th scope="col">Skipped</th><th scope="col">Failed</th></tr></thead>
              <tbody>
                {Object.entries(data.counts).sort().map(([t, c]) => (
                  <tr key={t}><th scope="row" style={{ fontWeight: 400 }}>{t}</th><td>{(c.pending ?? 0) + (c.sending ?? 0)}</td><td>{c.sent ?? 0}</td><td>{c.logged ?? 0}</td><td>{c.skipped ?? 0}</td><td>{c.failed ?? 0}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <form className="flex flex-wrap items-center gap-2 text-sm" onSubmit={e => { e.preventDefault(); load(q.trim()); }}>
            <label>One person's log <input type="email" value={q} onChange={e => setQ(e.target.value)} placeholder="email address" className="ml-1 rounded border border-border bg-background px-2 py-1" /></label>
            <button type="submit" className="k-btn-line">Show</button>
            {q && <button type="button" className="k-btn-line" onClick={() => { setQ(""); load(); }}>All recent</button>}
          </form>
          <div className="k-table-wrap" style={{ maxHeight: 320, overflowY: "auto" }}>
            <table className="k-table">
              <caption className="sr-only">Send log</caption>
              <thead><tr><th scope="col">To</th><th scope="col">Email</th><th scope="col">Status</th><th scope="col">Due (UTC)</th><th scope="col">Sent</th><th scope="col">Note</th></tr></thead>
              <tbody>
                {data.sends.length === 0 && <tr><td colSpan={6} style={{ textAlign: "left" }}>Nothing scheduled yet.</td></tr>}
                {data.sends.map(s => (
                  <tr key={s.id}><td>{s.email}</td><td>{s.template}</td><td>{s.status}</td><td>{when(s.dueAt)}</td><td>{when(s.sentAt)}</td><td style={{ whiteSpace: "normal", textAlign: "left" }}>{s.error ?? ""}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
