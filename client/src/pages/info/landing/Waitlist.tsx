import { useState } from "react";
import { Link } from "wouter";
import { isPreviewBuild, track } from "@/lib/analytics";

type Device = "iphone" | "dji" | "other";
type State =
  | { kind: "idle" }
  | { kind: "sending" }
  | { kind: "error"; message: string; field?: string }
  | { kind: "done"; duplicate: boolean };

const DEVICES: { id: Device; label: string }[] = [
  { id: "iphone", label: "iPhone" },
  { id: "dji", label: "DJI" },
  { id: "other", label: "Other" },
];

/** The iPhone beta waitlist on the landing page. Posts to /api/waitlist. */
export function Waitlist() {
  const preview = isPreviewBuild();
  const [email, setEmail] = useState("");
  const [device, setDevice] = useState<Device>("iphone");
  const [handle, setHandle] = useState("");
  const [website, setWebsite] = useState(""); // honeypot
  const [state, setState] = useState<State>({ kind: "idle" });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (preview) return;
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
      setState({ kind: "error", message: "Enter a valid email, like you@example.com.", field: "email" });
      return;
    }
    setState({ kind: "sending" });
    try {
      const r = await fetch("/api/waitlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), device, handle: handle.trim() || undefined, website }),
      });
      const body = await r.json().catch(() => ({}));
      if (r.status === 201 || r.status === 200) {
        const duplicate = body?.status === "duplicate";
        if (!duplicate) track("waitlist_signup");
        setState({ kind: "done", duplicate });
        return;
      }
      setState({ kind: "error", message: body?.error || "We couldn't add you just now. Try again in a minute.", field: body?.field });
    } catch {
      setState({ kind: "error", message: "No connection. Check you're online and try again." });
    }
  };

  const err = state.kind === "error" ? state : null;

  return (
    <section className="kf-beta" id="beta" aria-labelledby="kf-beta-title">
      <div className="kf-wrap">
        <div className="kf-beta-grid">
          <header className="kf-head" style={{ marginBottom: 0 }}>
            <p className="kf-kicker kf-mono" aria-hidden>iPhone beta</p>
            <h2 id="kf-beta-title" tabIndex={-1}>Shoot through film on your iPhone.</h2>
            <p className="kf-sub">
              The Kinora camera puts a film look in the viewfinder and hands the same look to your editor as a LUT.
              Join the list and we'll email a TestFlight link when a spot opens.
            </p>
            <p className="kf-fine">
              We only use your email to invite you to the beta and tell you when the app launches. No spam, never
              shared. <Link href="/privacy#waitlist" className="kf-link-inline">How we handle it</Link>.
            </p>
          </header>

          {preview ? (
            <div className="kf-form-done" data-testid="waitlist-preview">
              <strong>Join from the live site</strong>
              <p className="kf-sub" style={{ fontSize: 15 }}>
                This is a preview without a server, so it can't take sign-ups. Open Kinora's live site to get on the
                iPhone beta list.
              </p>
            </div>
          ) : state.kind === "done" ? (
            <div className="kf-form-done" role="status" data-testid="waitlist-done">
              <strong>{state.duplicate ? "You're already on the list." : "You're on the list."}</strong>
              <p className="kf-sub" style={{ fontSize: 15 }}>
                {state.duplicate
                  ? "That email is already waiting for a spot. We'll email a TestFlight link when one opens."
                  : "We'll email a TestFlight link when a spot opens. Meanwhile, Develop works in your browser today."}
              </p>
              <Link href="/develop" className="kf-btn-line" style={{ justifySelf: "start" }}>Develop a photo, free</Link>
            </div>
          ) : (
            <form className="kf-form" onSubmit={submit} noValidate data-testid="waitlist-form">
              <div>
                <label htmlFor="wl-email">Email</label>
                <input
                  id="wl-email" type="email" name="email" autoComplete="email" inputMode="email" required
                  placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)}
                  aria-invalid={err?.field === "email" || undefined} aria-describedby={err ? "wl-msg" : undefined}
                  data-testid="waitlist-email"
                />
              </div>
              <fieldset>
                <legend>What do you shoot on?</legend>
                <div className="kf-choice">
                  {DEVICES.map(d => (
                    <label key={d.id}>
                      <input type="radio" name="device" value={d.id} checked={device === d.id} onChange={() => setDevice(d.id)} data-testid={`waitlist-device-${d.id}`} />
                      <span>{d.label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <div>
                <label htmlFor="wl-handle">Instagram or TikTok handle <span className="kf-dim">(optional)</span></label>
                <input
                  id="wl-handle" type="text" name="handle" autoComplete="off" autoCapitalize="off" spellCheck={false}
                  placeholder="@yourname" maxLength={40} value={handle} onChange={e => setHandle(e.target.value)}
                  aria-invalid={err?.field === "handle" || undefined} data-testid="waitlist-handle"
                />
              </div>
              {/* Honeypot: hidden from people and screen readers */}
              <div aria-hidden="true" style={{ position: "absolute", left: "-10000px", width: 1, height: 1, overflow: "hidden" }}>
                <label htmlFor="wl-website">Website</label>
                <input id="wl-website" type="text" name="website" tabIndex={-1} autoComplete="off" value={website} onChange={e => setWebsite(e.target.value)} />
              </div>
              {err && <p id="wl-msg" className="kf-form-msg is-error" role="alert" data-testid="waitlist-error">{err.message}</p>}
              <button type="submit" className="kf-btn" disabled={state.kind === "sending"} data-testid="waitlist-submit">
                {state.kind === "sending" ? "Adding you…" : "Get the iPhone beta"}
              </button>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
