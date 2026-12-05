import { useState } from "react";
import { Link } from "wouter";
import { Heart, MoreHorizontal, Wand2 } from "lucide-react";
import { PostMenu } from "./PostMenu";
import { ago, community, mediaUrl, useLookHref, type CPost } from "@/lib/community";
import { lookCode } from "@/pages/lab/develop/film";
import { haptic } from "@/lib/motion";

/**
 * A community post: the edit, held down to see the original (when shared),
 * the look with "Use this look", likes, and report / block / delete.
 */
export function PostCard({ p, signedIn, onGone, onBlocked }: { p: CPost; signedIn: boolean; onGone?: (id: string) => void; onBlocked?: (handle: string) => void }) {
  const [likes, setLikes] = useState({ n: p.likes, on: p.liked });
  const [hold, setHold] = useState(false);
  const [menu, setMenu] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const href = useLookHref(p);
  const handle = p.author?.handle;
  const name = p.author?.displayName || (handle ? `@${handle}` : "Someone");

  const like = async () => {
    if (!signedIn) { setNote("Log in to like posts."); return; }
    const prev = likes;
    setLikes({ n: likes.n + (likes.on ? -1 : 1), on: !likes.on }); haptic("select");
    try { const r = await community.like(p.id); setLikes({ n: r.likes, on: r.liked }); } catch { setLikes(prev); }
  };

  return (
    <article className="cm-post dk-glass" data-testid="community-post">
      <header className="cm-ph">
        {handle ? (
          <Link href={`/u/${handle}`} className="cm-who">
            <Avatar url={p.author?.avatarUrl ?? null} label={name} />
            <span><b>{name}</b>{p.author?.displayName && <small>@{handle}</small>}</span>
          </Link>
        ) : <span className="cm-who"><Avatar url={null} label={name} /><b>{name}</b></span>}
        <time className="cm-time" dateTime={new Date(p.createdAt).toISOString()}>{ago(p.createdAt)}</time>
        <button type="button" className="cm-more" aria-label="More" onClick={() => setMenu(true)}><MoreHorizontal aria-hidden /></button>
      </header>

      <div className="cm-img" style={{ aspectRatio: `${p.width} / ${p.height}` }}
        onPointerDown={() => p.before && setHold(true)} onPointerUp={() => setHold(false)} onPointerLeave={() => setHold(false)} onPointerCancel={() => setHold(false)}>
        <img src={mediaUrl(p.after)} alt={p.caption || `Photo by ${name}`} loading="lazy" decoding="async" draggable={false} />
        {p.before && <img src={mediaUrl(p.before)} alt="" aria-hidden="true" className={`cm-before${hold ? " is-on" : ""}`} loading="lazy" decoding="async" draggable={false} />}
        {p.before && <span className="dk-code cm-hint">{hold ? "Original" : "Hold for the original"}</span>}
        {p.status === "hidden" && <span className="cm-hidden">Hidden while it's reviewed</span>}
      </div>

      <div className="cm-row">
        <button type="button" className={`cm-like${likes.on ? " is-on" : ""}`} onClick={like} aria-pressed={likes.on} aria-label={likes.on ? "Unlike" : "Like"} data-testid="community-like">
          <Heart aria-hidden /> <span>{likes.n}</span>
        </button>
        {p.lookName && (href
          ? <Link href={href} className="cm-look" data-testid="community-use-look"><span className="dk-code">{lookCode(p.lookName)}</span> Use this look <Wand2 aria-hidden /></Link>
          : <span className="cm-look"><span className="dk-code">{lookCode(p.lookName)}</span> {p.lookName}</span>)}
      </div>
      {p.caption && <p className="cm-cap">{p.caption}</p>}
      {note && <p className="dk-fine" role="status">{note} {!signedIn && <Link href="/auth" className="underline">Log in</Link>}</p>}

      <PostMenu p={p} open={menu} onClose={() => setMenu(false)} signedIn={signedIn} onGone={onGone} onBlocked={onBlocked} onNote={setNote} />
    </article>
  );
}

export function Avatar({ url, label, size = 34 }: { url: string | null; label: string; size?: number }) {
  return url
    ? <img className="cm-av" src={url} alt="" width={size} height={size} style={{ width: size, height: size }} />
    : <span className="cm-av" aria-hidden="true" style={{ width: size, height: size }}>{label.replace(/^@/, "").slice(0, 1).toUpperCase()}</span>;
}
