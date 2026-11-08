import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { CheckCircle2, Loader2 } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { queryClient } from "@/lib/queryClient";

type InviteState = "ok" | "already_yours" | "used" | "expired" | "invalid";
type View = "checking" | InviteState | "joined" | "member" | "error" | "preview";

/**
 * Beta invite (/beta?code=…). Signed out: sign up or log in, then come back
 * here with the code kept. Signed in with a usable code: join in one tap.
 * Invalid, used or expired codes get a plain explanation and a way forward.
 */
export default function Beta() {
  const { user, isLoading } = useAuth();
  const [, navigate] = useLocation();
  const code = new URLSearchParams(window.location.search).get("code")?.trim() ?? "";
  const [view, setView] = useState<View>(code ? "checking" : "invalid");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isBeta = !!(user as { beta?: boolean } | null)?.beta;
  const back = `/beta?code=${encodeURIComponent(code)}`;

  useEffect(() => {
    if (!code || isLoading) return;
    let live = true;
    fetch(`/api/beta/invite/${encodeURIComponent(code)}`, { credentials: "include" })
      .then(async r => {
        const body = await r.json().catch(() => ({}));
        if (!live) return;
        if (r.status === 404 && !body.state) { setView("preview"); return; }
        if (!r.ok) { setError(body.error || "We couldn't check your invite just now."); setView("error"); return; }
        setView(body.state as InviteState);
      })
      .catch(() => { if (live) { setError("No connection to the server. Check your connection and try again."); setView("error"); } });
    return () => { live = false; };
  }, [code, isLoading, user?.id]);

  const join = async () => {
    setBusy(true); setError(null);
    try {
      const r = await fetch("/api/beta/redeem", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) });
      const body = await r.json().catch(() => ({}));
      if (r.ok) {
        setView(body.state === "already_member" ? "member" : "joined");
        await queryClient.invalidateQueries({ queryKey: ["/api/user"] });
        await queryClient.invalidateQueries({ queryKey: ["/api/beta/me"] });
      } else {
        if (body.state) setView(body.state as InviteState);
        setError(body.error || "That didn't work. Try again in a minute.");
      }
    } catch {
      setError("No connection to the server. Check your connection and try again.");
    }
    setBusy(false);
  };

  const head = (eyebrow: string, title: string, lede: React.ReactNode) => (
    <div className="k-page-head">
      <p className="k-eyebrow">{eyebrow}</p>
      <h1 className="k-title">{title}</h1>
      <p className="k-lede">{lede}</p>
    </div>
  );

  let body: React.ReactNode;
  if (isLoading || view === "checking") {
    body = <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Checking your invite…</p>;
  } else if (view === "joined" || view === "member" || (isBeta && (view === "ok" || view === "already_yours" || view === "used"))) {
    body = (
      <>
        {head("Kinora beta", "You're in the beta.", "Thanks for helping. Your Home page now has a short first-run checklist, and a Send feedback button for anything that feels wrong.")}
        <p className="flex items-center gap-2 text-sm" role="status" data-testid="beta-joined"><CheckCircle2 className="h-4 w-4 text-[var(--k-safelight)]" aria-hidden /> Beta is on for {user?.email}.</p>
        <div className="flex flex-wrap gap-3"><button type="button" className="k-btn" onClick={() => navigate("/")} data-testid="beta-go-home">Go to your Home page</button></div>
      </>
    );
  } else if (view === "ok" || view === "already_yours") {
    body = user ? (
      <>
        {head("You're invited", "Join the Kinora beta", <>Your invite works once. It will be linked to <b>{user.email}</b>.</>)}
        <div className="flex flex-wrap gap-3">
          <button type="button" className="k-btn" onClick={join} disabled={busy} data-testid="beta-join">
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} Join the beta
          </button>
          <Link href="/" className="k-btn-line">Not now</Link>
        </div>
      </>
    ) : (
      <>
        {head("You're invited", "Join the Kinora beta", "Create a free account, or log in, and this invite joins it to the beta. It works once.")}
        <div className="flex flex-wrap gap-3">
          <Link href={`/auth?next=${encodeURIComponent(back)}`} className="k-btn" data-testid="beta-signup">Create an account</Link>
          <Link href={`/auth?mode=login&next=${encodeURIComponent(back)}`} className="k-btn-line" data-testid="beta-login">Log in</Link>
        </div>
      </>
    );
  } else if (view === "used") {
    body = head("Invite already used", "This invite has been used", "Invites work once. If it was yours, log in with the account you used it on. Otherwise reply to your invite email and we'll send a new one.");
  } else if (view === "expired") {
    body = head("Invite expired", "This invite has expired", "Invites last a limited time. Reply to your invite email and we'll send a fresh link straight over.");
  } else if (view === "preview") {
    body = head("Kinora beta", "Invites work on the live site", "This preview has no server to check invite codes. Open the link from your email on the live site.");
  } else if (view === "error") {
    body = head("Kinora beta", "We couldn't check your invite", error ?? "Try again in a minute.");
  } else {
    body = (
      <>
        {head("Kinora beta", "We don't recognise this invite", "Check you opened the whole link from your email: it ends in a long code. Not invited yet? Join the waitlist and we'll be in touch.")}
        <div className="flex flex-wrap gap-3"><Link href="/welcome#beta" className="k-btn-line" data-testid="beta-waitlist">Join the waitlist</Link></div>
      </>
    );
  }

  return (
    <main className="container mx-auto max-w-2xl space-y-5 px-4 py-12" data-testid="beta-page" data-state={view}>
      {body}
      {error && view !== "error" && <p role="alert" className="text-sm" data-testid="beta-error">{error}</p>}
    </main>
  );
}
