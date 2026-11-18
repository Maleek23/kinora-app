import { useEffect, useState } from "react";
import { Link } from "wouter";
import { Globe, Instagram, MapPin, PencilLine } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { community, mediaUrl, type PublicProfile } from "@/lib/community";
import { Avatar, PostCard } from "@/components/community/PostCard";

/** A public profile (/u/:handle): name, bio, links and posts. Email and phone are never shown. */
export default function ProfilePage({ handle }: { handle: string }) {
  const { user } = useAuth();
  const [p, setP] = useState<PublicProfile | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [view, setView] = useState<"grid" | "feed">("grid");
  useEffect(() => { setP(null); setErr(null); community.profile(handle).then(setP).catch((e) => setErr((e as Error).message)); }, [handle]);

  if (err) return <div className="cm"><div className="dk-empty dk-glass"><p className="dk-serif" style={{ fontSize: 26 }}>Not found</p><p className="dk-fine">{err}</p><Link href="/community" className="dk-btn-amber">Community</Link></div></div>;
  if (!p) return <div className="cm" aria-busy="true"><p className="dk-fine">Loading…</p></div>;
  if (p.blocked) return <div className="cm"><div className="dk-empty dk-glass"><p className="dk-fine">You blocked @{p.handle}.</p><button type="button" className="dk-btn-ghost" onClick={async () => { await community.block(p.handle, false); setP(await community.profile(p.handle)); }}>Unblock</button></div></div>;
  const name = p.displayName || `@${p.handle}`;
  return (
    <div className="cm" data-testid="profile-page">
      <section className="cm-prof">
        <Avatar url={p.avatarUrl} label={name} size={84} />
        <div className="cm-prof-t">
          <h1 className="dk-serif cm-h1">{name}</h1>
          <p className="dk-code">@{p.handle} · {p.count} {p.count === 1 ? "post" : "posts"}</p>
          {p.bio && <p className="cm-bio">{p.bio}</p>}
          <ul className="cm-links">
            {p.location && <li><MapPin aria-hidden /> {p.location}</li>}
            {p.website && <li><Globe aria-hidden /> <a href={p.website} target="_blank" rel="noopener noreferrer nofollow ugc">{p.website.replace(/^https?:\/\//, "").replace(/\/$/, "")}</a></li>}
            {p.instagram && <li><Instagram aria-hidden /> <a href={`https://instagram.com/${p.instagram}`} target="_blank" rel="noopener noreferrer nofollow ugc">@{p.instagram}</a></li>}
            {p.tiktok && <li>TikTok <a href={`https://www.tiktok.com/@${p.tiktok}`} target="_blank" rel="noopener noreferrer nofollow ugc">@{p.tiktok}</a></li>}
          </ul>
          {p.mine && <Link href="/me/profile" className="lib-pill dk-glass" data-testid="profile-edit"><PencilLine aria-hidden /> Edit profile</Link>}
        </div>
      </section>

      {p.posts.length > 0 && (
        <div className="dk-seg cm-seg" role="radiogroup" aria-label="View" style={{ "--n": 2, "--i": view === "grid" ? 0 : 1 } as React.CSSProperties}>
          <span className="dk-seg-i" aria-hidden="true" />
          <button type="button" role="radio" aria-checked={view === "grid"} onClick={() => setView("grid")}>Grid</button>
          <button type="button" role="radio" aria-checked={view === "feed"} onClick={() => setView("feed")}>Posts</button>
        </div>
      )}
      {p.posts.length === 0 && <p className="dk-fine">{p.mine ? "No posts yet. In Develop: … → Post to community." : "No posts yet."}</p>}
      {view === "grid" ? (
        <div className="cm-grid">
          {p.posts.map((x) => <button key={x.id} type="button" onClick={() => setView("feed")} aria-label={x.caption || "Post"}><img src={mediaUrl(x.after)} alt="" loading="lazy" decoding="async" /></button>)}
        </div>
      ) : (
        <div className="cm-feed">{p.posts.map((x) => <PostCard key={x.id} p={x} signedIn={!!user} onGone={(id) => setP({ ...p, posts: p.posts.filter((y) => y.id !== id), count: p.count - 1 })} />)}</div>
      )}
    </div>
  );
}
