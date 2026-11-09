import { useState } from "react";
import { useLocation } from "wouter";
import { Loader2, Trash2 } from "lucide-react";
import { queryClient } from "@/lib/queryClient";

/**
 * Delete account (Settings). Required in the iPhone app by App Store
 * guideline 5.1.1(v), and offered on the web too. Asks for the password and
 * the word DELETE, then POST /api/account/delete.
 */
export function DeleteAccount({ hasSubscription }: { hasSubscription: boolean }) {
  const [, navigate] = useLocation();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const r = await fetch("/api/account/delete", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password, confirm }) });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) { setError(body?.error || `We couldn't delete the account (${r.status}).`); return; }
      queryClient.setQueryData(["/api/user"], null);
      queryClient.clear();
      navigate("/welcome?deleted=1");
    } catch {
      setError("No connection. Nothing was deleted. Try again when you're online.");
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button type="button" className="k-btn-line" onClick={() => setOpen(true)} data-testid="button-delete-account">
        <Trash2 className="h-4 w-4" aria-hidden /> Delete account
      </button>
    );
  }
  return (
    <form onSubmit={submit} className="space-y-3" data-testid="delete-account-form" aria-labelledby="delete-account-title">
      <p id="delete-account-title" className="text-sm font-semibold">Delete your Kinora account?</p>
      <ul className="list-disc pl-5 text-sm text-muted-foreground space-y-1">
        <li>Your account, saved LUTs and beta membership are deleted. This can't be undone.</li>
        {hasSubscription && <li>Your subscription is cancelled now, with no further charges.</li>}
        <li>Looks and photos kept on this device stay on this device.</li>
        <li>Packs you bought can't be downloaded again. Keep copies of your zips.</li>
        <li>We keep a record of past payments without your name or email, as tax law requires.</li>
      </ul>
      <label className="block text-sm">
        Password
        <input type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)}
          className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2" data-testid="input-delete-password" />
      </label>
      <label className="block text-sm">
        Type DELETE to confirm
        <input type="text" autoCapitalize="characters" autoComplete="off" required value={confirm} onChange={e => setConfirm(e.target.value)}
          className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2" data-testid="input-delete-confirm" />
      </label>
      {error && <p role="alert" className="text-sm text-destructive" data-testid="delete-account-error">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="k-btn" disabled={busy || confirm !== "DELETE" || !password} data-testid="button-delete-account-confirm">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null} Delete my account
        </button>
        <button type="button" className="k-btn-line" onClick={() => { setOpen(false); setError(null); }} data-testid="button-delete-account-cancel">Keep my account</button>
      </div>
    </form>
  );
}
