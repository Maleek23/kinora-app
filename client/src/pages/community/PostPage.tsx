import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { Eye, Heart, MoreHorizontal, Wand2 } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { ago, community, mediaUrl, useLookHref, type CPost } from "@/lib/community";
import { lookCode } from "@/pages/lab/develop/film";
import { haptic } from "@/lib/motion";
import { Avatar } from "@/components/community/PostCard";
import { PostMenu } from "@/components/community/PostMenu";

/**
 * One post (/p/:id): the photo large, "Hold to see original" when the person
 * shared it, the look, likes and "Use this look".
 */
export default function PostPage({ id }: { id: string }) {
  const { user } = useAuth();
  const [, navigate] = useLocation();
  const [p, setP] = useState<CPost | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [hold, setHold] = useState(false);
  const [likes, setLikes] = useState({ n: 0, on: false });
  const [menu, setMenu] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    setP(null); setErr(null);
    community.post1(id).then((r) => { setP(r.post); setLikes({ n: r.post.likes, on: r.post.liked }); }).catch((e) => setErr((e as Error).message));
  }, [id]);

  if (err) return <div className="cm"><div className="dk-empty dk-glass"><p className="dk-serif" style={{ fontSize: 22 }}>Not available</p><p className="dk-fine">{err}</p><Link href="/community" className="dk-btn-amber">Back to the Darkroom</Link></div></div>;
  if (!p) return <div className="cm" aria-busy="true"><div className="cm-skel" style={{ height: 460 }} /></div>;

  const handle = p.author?.handle;
  const name = p.author?.displayName || (handle ? `@${handle}` : "Someone");
  const href = useLookHref(p);
  const title = p.caption.split("\n")[0];
  const rest = p.caption.slice(title.length).trim();
  const like = async () => {
    if (!user) { setNote("Log in to like posts."); return; }
    const prev = likes;
    setLikes({ n: likes.n + (likes.on ? -1 : 1), on: !likes.on }); haptic("select");
    try { const r = await community.like(p.id); setLikes({ n: r.likes, on: r.liked }); } catch { setLikes(prev); }
  };
  const holdOn = () => { if (p.before) { setHold(true); haptic("select"); } };
  const holdOff = () => setHold(false);
  const keyHold = (e: React.KeyboardEvent) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); if (e.type === "keydown") holdOn(); else holdOff(); } };

  return (
    <article className="cm pp" data-testid="post-page">
      <div className="pp-ph" style={{ aspectRatio: `${p.width} / ${p.height}` }}
        onPointerDown={holdOn} onPointerUp={holdOff} onPointerLeave={holdOff} onPointerCancel={holdOff} onContextMenu={(e) => e.preventDefault()}>
        <img src={mediaUrl(p.after)} alt={p.caption || `Photo by ${name}`} decoding="async" draggable={false} />
        {p.before && <img src={mediaUrl(p.before)} alt="" aria-hidden="true" className={`cm-before${hold ? " is-on" : ""}`} decoding="async" draggable={false} />}
        <span className="pp-scrim" aria-hidden="true" />
        {p.before && (
          <button type="button" className={`pp-hold${hold ? " is-on" : ""}`} data-testid="post-hold"
            aria-label="Hold to see the original photo" aria-pressed={hold}
            onPointerDown={(e) => { e.stopPropagation(); holdOn(); }} onPointerUp={holdOff} onPointerLeave={holdOff} onKeyDown={keyHold} onKeyUp={keyHold}>
            <Eye aria-hidden /><span>{hold ? "Original" : "Hold to see original"}</span>
          </button>
        )}
        {p.lookName && <span className="dk-code pp-code">{hold ? "Original" : lookCode(p.lookName)}</span>}
        {p.status === "hidden" && <span className="cm-hidden">Hidden while it's reviewed</span>}
      </div>

      <header className="pp-who">
        {handle ? (
          <Link href={`/u/${handle}`} className="cm-who" data-testid="post-author">
            <Avatar url={p.author?.avatarUrl ?? null} label={name} size={38} />
            <span><b>{name}</b><small>{p.author?.displayName ? `@${handle} · ` : ""}{ago(p.createdAt)}</small></span>
          </Link>
        ) : <span className="cm-who"><Avatar url={null} label={name} size={38} /><b>{name}</b></span>}
        <button type="button" className="cm-more" aria-label="More" onClick={() => setMenu(true)}><MoreHorizontal aria-hidden /></button>
      </header>

      {title && <h1 className="dk-serif pp-title">{title}</h1>}
      {rest && <p className="cm-cap" style={{ padding: 0 }}>{rest}</p>}

      {p.lookName && (
        <dl className="pp-specs">
          <div><dt>Look</dt><dd>{lookCode(p.lookName)}</dd></div>
          <div><dt>Name</dt><dd>{p.lookName.replace(/^\S+\s/, "")}</dd></div>
          <div><dt>Original</dt><dd>{p.before ? "Shared" : "Not shared"}</dd></div>
        </dl>
      )}

      <div className="pp-bar">
        <button type="button" className={`cm-like${likes.on ? " is-on" : ""}`} onClick={like} aria-pressed={likes.on} aria-label={likes.on ? "Unlike" : "Like"} data-testid="post-like">
          <Heart aria-hidden /> <span>{likes.n}</span>
        </button>
        {href
          ? <Link href={href} className="dk-btn-amber pp-use" data-testid="post-use-look"><Wand2 aria-hidden /> Use this look</Link>
          : <button type="button" className="dk-btn-ghost pp-use" onClick={() => navigate("/lab")}>Develop your own</button>}
      </div>
      {note && <p className="dk-fine" role="status">{note} {!user && <Link href="/auth" className="underline">Log in</Link>}</p>}

      <PostMenu p={p} open={menu} onClose={() => setMenu(false)} signedIn={!!user} onNote={setNote}
        onGone={() => navigate("/community", { replace: true })} onBlocked={() => navigate("/community", { replace: true })} />
    </article>
  );
}
