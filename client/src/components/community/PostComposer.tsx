import { useEffect, useState } from "react";
import { Link } from "wouter";
import { Check, ShieldCheck } from "lucide-react";
import { KSheet } from "@/components/shell/KSheet";
import { useAuth } from "@/hooks/use-auth";
import { community, toJpeg, type CPost, type MyProfile } from "@/lib/community";
import { haptic } from "@/lib/motion";

/**
 * Post to community, from Develop. Makes the edited photo (and, if wanted, the
 * original) only when the person taps Post, then uploads it. First time:
 * choose a handle and agree to the guidelines, right here.
 */
export function PostComposer({ open, onClose, render, original, lookName, look, recipe }: {
  open: boolean; onClose: () => void;
  /** The edited photo, rendered by Develop at about 1600 px. */
  render: () => Promise<Blob>;
  original: Blob;
  lookName: string | null; look: string | null; recipe: string | null;
}) {
  const { user } = useAuth();
  const [me, setMe] = useState<MyProfile | null>(null);
  const [handle, setHandle] = useState("");
  const [agree, setAgree] = useState(false);
  const [caption, setCaption] = useState("");
  const [withBefore, setWithBefore] = useState(true);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState<null | string>(null);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<CPost | null>(null);

  useEffect(() => {
    if (!open) return;
    setDone(null); setErr(null);
    if (user) community.me().then((m) => { setMe(m); setHandle(m.profile?.handle ?? ""); setAgree(!!m.profile?.guidelinesAt); }).catch(() => setMe(null));
    let url: string | null = null;
    render().then((b) => { url = URL.createObjectURL(b); setPreview(url); }).catch(() => setPreview(null));
    return () => { if (url) URL.revokeObjectURL(url); setPreview(null); };
  }, [open, user]); // eslint-disable-line react-hooks/exhaustive-deps

  const needHandle = !me?.profile?.handle, needGuidelines = !me?.profile?.guidelinesAt;
  const go = async () => {
    setErr(null);
    try {
      if (needHandle) { setBusy("Saving your handle"); await community.saveMe({ handle: handle.replace(/^@/, "").toLowerCase() }); }
      if (needGuidelines) { if (!agree) { setErr("Agree to the community guidelines to post."); setBusy(null); return; } await community.acceptGuidelines(); }
      setBusy("Preparing the photo");
      const after = await render();
      const before = withBefore ? await toJpeg(original, 1080, 0.86) : null;
      setBusy("Posting");
      const r = await community.post({ after, before, caption, look, lookName, recipe });
      haptic("success"); setDone(r.post);
    } catch (e) { setErr((e as Error).message); }
    finally { setBusy(null); }
  };

  return (
    <KSheet open={open} onOpenChange={(v) => !v && !busy && onClose()} eyebrow="Community" title={done ? "Posted" : "Post to community"}
      description={done ? undefined : "Only this photo is uploaded, when you tap Post. Its location and camera details are removed first."} testId="post-composer">
      {!user ? (
        <div className="cm-comp">
          <p className="dk-fine">Log in to post, so the photo is linked to your profile and you can delete it later.</p>
          <Link href={`/auth?next=${encodeURIComponent(location.pathname + location.search)}`} className="dk-btn-amber">Log in or create an account</Link>
        </div>
      ) : done ? (
        <div className="cm-comp">
          <p className="cm-ok"><Check aria-hidden /> It's live in the community{done.lookName ? `, with ${done.lookName} attached` : ""}.</p>
          <div className="cm-comp-acts">
            <Link href="/community" className="dk-btn-amber">See it in the community</Link>
            {done.author?.handle && <Link href={`/u/${done.author.handle}`} className="dk-btn-ghost">Your profile</Link>}
          </div>
        </div>
      ) : (
        <div className="cm-comp">
          {preview ? <img className="cm-comp-img" src={preview} alt="Your edit" /> : <div className="cm-comp-img is-loading" aria-busy="true" />}
          {lookName && <p className="dk-fine">Look attached: <b>{lookName}</b>. People can tap "Use this look" to try it.</p>}
          <label className="cm-field"><span>Caption</span><span className="cm-in"><textarea rows={2} maxLength={280} value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="Where, when, how you made it" /></span></label>
          <label className="dk-check"><input type="checkbox" checked={withBefore} onChange={(e) => setWithBefore(e.target.checked)} /><span>Include the original, so people can hold to compare</span></label>
          {me && needHandle && (
            <label className="cm-field"><span>Choose a handle</span><span className="cm-in"><i>@</i><input value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="yourname" maxLength={24} autoCapitalize="none" autoCorrect="off" /></span><small>Shown on your posts. You can add a name, bio and links in your profile.</small></label>
          )}
          {me && needGuidelines && (
            <label className="dk-check"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} data-testid="composer-agree" />
              <span><ShieldCheck aria-hidden className="inline h-4 w-4" /> I agree to the <Link href="/community/guidelines" className="underline">community guidelines</Link>: my own photos, no nudity, hate or harassment.</span></label>
          )}
          {err && <p className="dk-fine" role="alert" style={{ color: "#FF7A5C" }}>{err}</p>}
          <button type="button" className="dk-btn-amber cm-save" disabled={!!busy || (needHandle && handle.length < 3) || !me} onClick={go} data-testid="composer-post">{busy ? `${busy}…` : "Post"}</button>
        </div>
      )}
    </KSheet>
  );
}
