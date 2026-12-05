import { useEffect, useState } from "react";
import { Link } from "wouter";
import { Check, Globe, Instagram, MapPin, MoreHorizontal, PencilLine, Share2 } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { community, mediaUrl, type Person, type PublicProfile } from "@/lib/community";
import { lookCode } from "@/pages/lab/develop/film";
import { haptic } from "@/lib/motion";
import { Avatar } from "@/components/community/PostCard";
import { KSheet } from "@/components/shell/KSheet";

/**
 * A public profile (/u/:handle): name, stats (posts, followers, following),
 * Follow, bio and links, and a grid of posts. Email and phone are never shown.
 */
export default function ProfilePage({ handle }: { handle: string }) {
  const { user } = useAuth();
  const [p, setP] = useState<PublicProfile | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [list, setList] = useState<null | "followers" | "following">(null);
  const [people, setPeople] = useState<Person[] | null>(null);
  const [menu, setMenu] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { setP(null); setErr(null); community.profile(handle).then(setP).catch((e) => setErr((e as Error).message)); }, [handle]);
  useEffect(() => { if (!list || !p) return; setPeople(null); community.people(p.handle, list).then((r) => setPeople(r.people)).catch(() => setPeople([])); }, [list, p?.handle]);

  if (err) return <div className="cm"><div className="dk-empty dk-glass"><p className="dk-serif" style={{ fontSize: 22 }}>Not found</p><p className="dk-fine">{err}</p><Link href="/community" className="dk-btn-amber">Back to the Darkroom</Link></div></div>;
  if (!p) return <div className="cm" aria-busy="true"><div className="cm-skel is-s" style={{ height: 260 }} /></div>;
  if (p.blocked) return <div className="cm"><div className="dk-empty dk-glass"><p className="dk-fine">You blocked @{p.handle}.</p><button type="button" className="dk-btn-ghost" onClick={async () => { await community.block(p.handle, false); setP(await community.profile(p.handle)); }}>Unblock</button></div></div>;
  const name = p.displayName || `@${p.handle}`;

  const follow = async () => {
    if (!user) { setNote("Log in to follow people."); return; }
    const on = !p.followed; setBusy(true); haptic("select");
    setP({ ...p, followed: on, followers: p.followers + (on ? 1 : -1) });
    try { const r = await community.follow(p.handle, on); setP((x) => x && { ...x, followed: r.following, followers: r.followers }); }
    catch (e) { setP((x) => x && { ...x, followed: !on, followers: p.followers }); setNote((e as Error).message); }
    setBusy(false);
  };
  const share = async () => {
    const url = `${location.origin}/u/${p.handle}`;
    const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> };
    try {
      if (nav.share) await nav.share({ title: `${name} on Kinora`, url });
      else { await navigator.clipboard.writeText(url); setNote("Profile link copied."); }
    } catch { /* closed the share sheet */ }
  };

  return (
    <div className="cm prof" data-testid="profile-page">
      {!p.mine && (
        <div className="prof-top">
          <button type="button" className="dk-ibtn dk-glass" aria-label="More options" onClick={() => setMenu(true)}><MoreHorizontal aria-hidden /></button>
        </div>
      )}
      <section className="prof-id">
        <Avatar url={p.avatarUrl} label={name} size={92} />
        <h1 className="dk-serif prof-name">{name}</h1>
        {(p.displayName || p.location || p.followsYou) && (
          <p className="prof-handle">
            {p.displayName && <span>@{p.handle}</span>}
            {p.location && <span><MapPin aria-hidden /> {p.location}</span>}
            {p.followsYou && <span className="prof-chip">Follows you</span>}
          </p>
        )}
      </section>

      <div className="prof-stats">
        <div className="prof-stat dk-glass"><b>{p.count}</b><span>{p.count === 1 ? "Post" : "Posts"}</span></div>
        <button type="button" className="prof-stat dk-glass" onClick={() => setList("followers")} data-testid="profile-followers"><b>{p.followers}</b><span>{p.followers === 1 ? "Follower" : "Followers"}</span></button>
        <button type="button" className="prof-stat dk-glass" onClick={() => setList("following")} data-testid="profile-following"><b>{p.following}</b><span>Following</span></button>
      </div>

      <div className="prof-cta">
        {p.mine
          ? <Link href="/me/profile" className="dk-btn-amber" data-testid="profile-edit"><PencilLine aria-hidden /> Edit profile</Link>
          : <button type="button" className={p.followed ? "dk-btn-ghost dk-glass" : "dk-btn-amber"} onClick={follow} disabled={busy} aria-pressed={p.followed} data-testid="profile-follow">
              {p.followed ? <><Check aria-hidden /> Following</> : p.followsYou ? "Follow back" : "Follow"}
            </button>}
        <button type="button" className="dk-btn-ghost dk-glass" onClick={share} data-testid="profile-share"><Share2 aria-hidden /> Share profile</button>
      </div>
      {note && <p className="dk-fine" role="status">{note} {!user && <Link href="/auth" className="underline">Log in</Link>}</p>}

      {(p.bio || p.website || p.instagram || p.tiktok) && (
        <div className="prof-about">
          {p.bio && <p className="cm-bio">{p.bio}</p>}
          <ul className="cm-links">
            {p.website && <li><Globe aria-hidden /> <a href={p.website} target="_blank" rel="noopener noreferrer nofollow ugc">{p.website.replace(/^https?:\/\//, "").replace(/\/$/, "")}</a></li>}
            {p.instagram && <li><Instagram aria-hidden /> <a href={`https://instagram.com/${p.instagram}`} target="_blank" rel="noopener noreferrer nofollow ugc">@{p.instagram}</a></li>}
            {p.tiktok && <li>TikTok <a href={`https://www.tiktok.com/@${p.tiktok}`} target="_blank" rel="noopener noreferrer nofollow ugc">@{p.tiktok}</a></li>}
          </ul>
        </div>
      )}

      <div className="sec-h cm-sec"><h2>Posts</h2><span className="dk-code">{p.count} {p.count === 1 ? "frame" : "frames"}</span></div>
      {p.posts.length === 0
        ? <p className="dk-fine">{p.mine ? "No posts yet. In Develop: … → Post to community." : "No posts yet."}</p>
        : <div className="cm-grid">
            {p.posts.map((x) => (
              <Link key={x.id} href={`/p/${x.id}`} aria-label={x.caption || "Post"}>
                <img src={mediaUrl(x.after)} alt="" loading="lazy" decoding="async" />
                {x.lookName && <span className="dk-code cm-tile-code">{lookCode(x.lookName)}</span>}
              </Link>
            ))}
          </div>}

      <KSheet open={!!list} onOpenChange={(v) => !v && setList(null)} eyebrow={`@${p.handle}`} title={list === "followers" ? "Followers" : "Following"} testId="profile-people">
        {people === null ? <p className="dk-fine">Loading…</p>
          : people.length === 0 ? <p className="dk-fine">{list === "followers" ? "No followers yet." : "Not following anyone yet."}</p>
          : <ul className="cm-people">
              {people.map((x) => (
                <li key={x.handle}>
                  <Link href={`/u/${x.handle}`} className="cm-who" onClick={() => setList(null)}>
                    <Avatar url={x.avatarUrl} label={x.displayName || x.handle} size={38} />
                    <span><b>{x.displayName || `@${x.handle}`}</b>{x.displayName && <small>@{x.handle}</small>}</span>
                  </Link>
                </li>
              ))}
            </ul>}
      </KSheet>

      <KSheet open={menu} onOpenChange={setMenu} title={`@${p.handle}`} testId="profile-menu">
        <div className="cm-menu">
          <button type="button" className="is-danger" onClick={async () => {
            setMenu(false);
            if (!user) { setNote("Log in to block someone."); return; }
            await community.block(p.handle).catch(() => undefined); setP(await community.profile(p.handle));
          }}>Block @{p.handle}</button>
          <button type="button" onClick={() => setMenu(false)}>Cancel</button>
        </div>
      </KSheet>
    </div>
  );
}
