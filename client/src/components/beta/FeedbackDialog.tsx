import { useRef, useState } from "react";
import { Loader2, MessageSquare, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { track } from "@/lib/analytics";
import { queryClient } from "@/lib/queryClient";

/** Downscale a screenshot in the browser (longest edge 1600 px, JPEG) so it stays small on the server. */
async function shrink(file: File): Promise<string> {
  const bmp = await createImageBitmap(file);
  const s = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return c.toDataURL("image/jpeg", 0.85);
}

/**
 * In-app feedback: a note and an optional screenshot, stored on Kinora's
 * server and listed in /admin. Counts a feedback_sent event (anonymous).
 */
export function FeedbackButton({ className = "k-btn-line", label = "Send feedback" }: { className?: string; label?: string }) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [shot, setShot] = useState<string | null>(null);
  const [shotName, setShotName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const reset = () => { setMessage(""); setShot(null); setShotName(""); setError(null); setSent(false); if (fileRef.current) fileRef.current.value = ""; };

  const pick = async (f: File | undefined) => {
    setError(null);
    if (!f) return;
    if (!/^image\//.test(f.type)) { setError("Choose an image file (PNG, JPEG or WebP)."); return; }
    try { setShot(await shrink(f)); setShotName(f.name); }
    catch { setError("We couldn't read that image. Try another screenshot."); }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (message.trim().length < 3) { setError("Tell us a little more: at least a few words."); return; }
    setBusy(true);
    try {
      const r = await fetch("/api/feedback", {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: message.trim(), page: window.location.pathname.slice(0, 200), ...(shot ? { screenshot: shot } : {}) }),
      });
      const body = await r.json().catch(() => ({}));
      if (r.ok) {
        track("feedback_sent");
        setSent(true);
        void queryClient.invalidateQueries({ queryKey: ["/api/beta/me"] });
      } else if (r.status === 404) setError("Feedback goes to Kinora's server. Open the live site to send it, or email us.");
      else setError(body.error || "We couldn't send that. Copy your note, then try again in a minute.");
    } catch {
      setError("No connection to the server. Copy your note, then try again.");
    }
    setBusy(false);
  };

  return (
    <>
      <button type="button" className={className} onClick={() => { reset(); setOpen(true); }} data-testid="feedback-open">
        <MessageSquare className="h-4 w-4" aria-hidden /> {label}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg" data-testid="feedback-dialog">
          <DialogTitle>Send feedback</DialogTitle>
          <DialogDescription>What felt wrong, what you expected, or what you'd like next. It goes straight to the Kinora team.</DialogDescription>
          {sent ? (
            <div className="space-y-4" role="status" data-testid="feedback-sent">
              <p className="text-sm">Thanks, that's with us. We read every note.</p>
              <div className="flex gap-3"><button type="button" className="k-btn" onClick={() => setOpen(false)}>Done</button><button type="button" className="k-btn-line" onClick={reset}>Send another</button></div>
            </div>
          ) : (
            <form className="space-y-4" onSubmit={submit}>
              <label className="grid gap-1 text-sm font-medium">Your note
                <textarea value={message} onChange={e => setMessage(e.target.value)} rows={5} maxLength={5000} required
                  placeholder="e.g. Skin looked too orange with N-500T on my night shots."
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm font-normal" data-testid="feedback-message" />
              </label>
              <div className="grid gap-1 text-sm">
                <span className="font-medium">Screenshot <span className="font-normal text-muted-foreground">(optional)</span></span>
                <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" onChange={e => pick(e.target.files?.[0])} className="text-sm" data-testid="feedback-file" />
                {shot && (
                  <span className="flex items-center gap-2 text-xs text-muted-foreground">
                    <img src={shot} alt="" className="h-10 w-16 rounded object-cover" /> {shotName}
                    <button type="button" className="inline-flex h-8 w-8 items-center justify-center" onClick={() => { setShot(null); setShotName(""); if (fileRef.current) fileRef.current.value = ""; }} aria-label="Remove screenshot"><X className="h-4 w-4" /></button>
                  </span>
                )}
              </div>
              <p className="text-xs text-muted-foreground">We store your note, screenshot, email and the page you were on, to follow up. Nothing else.</p>
              {error && <p role="alert" className="text-sm" data-testid="feedback-error">{error}</p>}
              <div className="flex gap-3">
                <button type="submit" className="k-btn" disabled={busy} data-testid="feedback-submit">{busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} Send feedback</button>
                <button type="button" className="k-btn-line" onClick={() => setOpen(false)}>Cancel</button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
