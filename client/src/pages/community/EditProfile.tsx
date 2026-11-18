import { useEffect, useRef, useState } from "react";
import { Link, Redirect, useLocation } from "wouter";
import { Camera, Lock } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { queryClient } from "@/lib/queryClient";
import { community, type MyProfile } from "@/lib/community";
import { Avatar } from "@/components/community/PostCard";

type Form = { handle: string; displayName: string; bio: string; location: string; website: string; instagram: string; tiktok: string; phone: string };

/**
 * Edit profile (/me/profile). Public: handle, name, photo, bio, place, links.
 * Private (only you, and Kinora's admin): your email and phone.
 */
export default function EditProfile() {
  const { user, isLoading } = useAuth();
  const [, navigate] = useLocation();
  const [me, setMe] = useState<MyProfile | null>(null);
  const [f, setF] = useState<Form | null>(null);
  const [err, setErr] = useState<{ text: string; field?: string } | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const [avatar, setAvatar] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    community.me().then((m) => {
      setMe(m); setAvatar(m.public.avatarUrl);
      setF({ handle: m.profile?.handle ?? "", displayName: m.profile?.displayName ?? "", bio: m.public.bio ?? "", location: m.profile?.location ?? "", website: m.public.website ?? "", instagram: m.public.instagram ?? "", tiktok: m.profile?.tiktok ?? "", phone: m.private.phone ?? "" });
    }).catch((e) => setErr({ text: (e as Error).message }));
  }, [user]);

  if (!isLoading && !user) return <Redirect to="/auth?next=/me/profile" />;
  if (!f || !me) return <div className="cm" aria-busy="true"><p className="dk-fine">{err?.text ?? "Loading your profile…"}</p></div>;

  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => { setF({ ...f, [k]: e.target.value }); setSaved(false); };
  const save = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await community.saveMe({ ...f, handle: f.handle.replace(/^@/, "").toLowerCase() });
      setSaved(true); queryClient.invalidateQueries({ queryKey: ["/api/user"] });
      setTimeout(() => navigate(`/u/${r.handle}`), 500);
    } catch (e) { const x = e as Error & { field?: string }; setErr({ text: x.message, field: x.field }); }
    finally { setBusy(false); }
  };
  const field = (k: keyof Form, label: string, o: { ph?: string; hint?: string; type?: string; max?: number; area?: boolean; lead?: string } = {}) => (
    <label className={`cm-field${err?.field === k ? " is-err" : ""}`}>
      <span>{label}</span>
      <span className="cm-in">
        {o.lead && <i>{o.lead}</i>}
        {o.area
          ? <textarea value={f[k]} onChange={set(k)} maxLength={o.max} rows={3} placeholder={o.ph} />
          : <input value={f[k]} onChange={set(k)} maxLength={o.max} placeholder={o.ph} type={o.type ?? "text"} autoCapitalize={k === "displayName" || k === "location" ? "words" : "none"} autoCorrect="off" spellCheck={false} />}
      </span>
      {o.hint && <small>{o.hint}</small>}
    </label>
  );

  return (
    <div className="cm cm-edit" data-testid="edit-profile">
      <header className="cm-head"><div><p className="dk-eyebrow-c">Profile</p><h1 className="dk-serif cm-h1">Your profile</h1></div></header>

      <div className="cm-avrow">
        <Avatar url={avatar} label={f.displayName || f.handle || user?.email || "?"} size={72} />
        <button type="button" className="lib-pill dk-glass" onClick={() => file.current?.click()}><Camera aria-hidden /> Change photo</button>
        <input ref={file} type="file" accept="image/*" className="sr-only" onChange={async (e) => {
          const fl = e.target.files?.[0]; e.target.value = ""; if (!fl) return;
          const fd = new FormData(); fd.append("avatar", fl);
          const r = await fetch("/api/profile/avatar", { method: "POST", body: fd, credentials: "include" });
          if (r.ok) { const j = await r.json(); setAvatar(j.avatarUrl); } else setErr({ text: "That photo couldn't be used." });
        }} />
      </div>

      <section className="cm-fields" aria-label="Public">
        <p className="dk-flabel">Public</p>
        {field("handle", "Handle", { lead: "@", ph: "yourname", max: 24, hint: "3 to 24 letters, numbers, dots or underscores. Your profile is kinora/u/handle." })}
        {field("displayName", "Name", { ph: "Your name", max: 40 })}
        {field("bio", "Bio", { area: true, max: 300, ph: "What you shoot, what you love" })}
        {field("location", "Where you're based", { ph: "City", max: 60 })}
        {field("website", "Website", { ph: "yoursite.com", max: 200, type: "url" })}
        {field("instagram", "Instagram", { lead: "@", max: 40 })}
        {field("tiktok", "TikTok", { lead: "@", max: 40 })}
      </section>

      <section className="cm-fields cm-private" aria-label="Private">
        <p className="dk-flabel"><Lock aria-hidden /> Private: only you and Kinora's admin see these</p>
        <label className="cm-field"><span>Email</span><span className="cm-in"><input value={me.private.email} readOnly aria-readonly="true" /></span><small>Change it in <Link href="/settings" className="underline">Settings</Link>.</small></label>
        {field("phone", "Phone", { type: "tel", ph: "+1 …", max: 24, hint: "Never shown on your profile or to anyone else." })}
      </section>

      {err && <p className="dk-fine" role="alert" style={{ color: "#FF7A5C" }}>{err.text}</p>}
      <button type="button" className="dk-btn-amber cm-save" disabled={busy || !f.handle} onClick={save} data-testid="profile-save">{saved ? "Saved" : busy ? "Saving…" : "Save profile"}</button>
    </div>
  );
}
