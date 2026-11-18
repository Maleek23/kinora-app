import { useEffect, useState } from "react";
import { Link } from "wouter";
import { UserRound } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { community, type CPost } from "@/lib/community";
import { PostCard } from "@/components/community/PostCard";

/**
 * Community (/community): edits people chose to share, each with its look.
 * New or Top (last 30 days). Posting starts in Develop (… → Post to community).
 */
export default function CommunityPage() {
  const { user } = useAuth();
  const [sort, setSort] = useState<"new" | "top">("new");
  const [posts, setPosts] = useState<CPost[] | null>(null);
  const [more, setMore] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [me, setMe] = useState<string | null>(null);

  useEffect(() => { if (user) community.me().then((m) => setMe(m.profile?.handle ?? null)).catch(() => setMe(null)); }, [user]);
  useEffect(() => {
    let alive = true; setPosts(null); setErr(null); setMore(true);
    community.feed(sort).then((r) => { if (alive) { setPosts(r.posts); setMore(r.posts.length === 20); } })
      .catch((e) => alive && setErr((e as Error & { status?: number }).status === 404 ? "The community needs Kinora's server. Open the live site to see it." : (e as Error).message));
    return () => { alive = false; };
  }, [sort]);

  const loadMore = async () => {
    if (!posts?.length) return;
    const r = await community.feed(sort, posts[posts.length - 1].createdAt).catch(() => ({ posts: [] as CPost[] }));
    setPosts([...posts, ...r.posts]); setMore(r.posts.length === 20);
  };

  return (
    <div className="cm" data-testid="community-page">
      <header className="cm-head">
        <div>
          <p className="dk-eyebrow-c">Community</p>
          <h1 className="dk-serif cm-h1">What people are <em>developing.</em></h1>
          <p className="dk-fine">Every post carries its look. Tap "Use this look" to try it on your own photo.</p>
        </div>
        {user && (me
          ? <Link href={`/u/${me}`} className="lib-pill dk-glass" data-testid="community-my-profile"><UserRound aria-hidden /> @{me}</Link>
          : <Link href="/me/profile" className="lib-pill dk-glass"><UserRound aria-hidden /> Set up your profile</Link>)}
      </header>

      <div className="dk-seg cm-seg" role="radiogroup" aria-label="Sort" style={{ "--n": 2, "--i": sort === "new" ? 0 : 1 } as React.CSSProperties}>
        <span className="dk-seg-i" aria-hidden="true" />
        <button type="button" role="radio" aria-checked={sort === "new"} onClick={() => setSort("new")}>New</button>
        <button type="button" role="radio" aria-checked={sort === "top"} onClick={() => setSort("top")}>Top this month</button>
      </div>

      {err && <p className="dk-fine" role="alert">{err}</p>}
      {!err && posts === null && <div className="cm-feed" aria-busy="true">{[0, 1].map((k) => <div key={k} className="cm-post dk-glass cm-ph-skel" />)}</div>}
      {posts && posts.length === 0 && (
        <div className="dk-empty dk-glass">
          <p className="dk-serif" style={{ fontSize: 26 }}>Nothing here yet</p>
          <p className="dk-fine">Be the first: open a photo in Develop, then … → Post to community.</p>
          <Link href="/lab" className="dk-btn-amber">Develop a photo</Link>
        </div>
      )}
      {posts && posts.length > 0 && (
        <div className="cm-feed">
          {posts.map((p) => <PostCard key={p.id} p={p} signedIn={!!user} onGone={(id) => setPosts((l) => l?.filter((x) => x.id !== id) ?? l)} onBlocked={(h) => setPosts((l) => l?.filter((x) => x.author?.handle !== h) ?? l)} />)}
          {more && <button type="button" className="lib-more dk-glass" onClick={loadMore}>Show more</button>}
        </div>
      )}
      <p className="dk-fine cm-foot">Posts are photos people chose to share. Location and camera details are removed. <Link href="/community/guidelines" className="underline">Community guidelines</Link></p>
    </div>
  );
}
