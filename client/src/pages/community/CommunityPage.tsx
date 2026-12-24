import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { ChevronRight, Gamepad2, UserRound } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { flagOn } from "@/lib/flags";
import { community, mediaUrl, useLookHref, type CPost, type FeedTab } from "@/lib/community";
import { lookCode } from "@/pages/lab/develop/film";
import { Masonry } from "@/components/community/PostTile";

type Tab = FeedTab | "looks" | "play";

/**
 * The Darkroom (/community): For you (the month's most-liked post as a cover,
 * then everything new), Following (people you follow), Popular (the looks people
 * are posting with) and Play. Posting starts in Develop (… → Post to community).
 */
export default function CommunityPage() {
  const { user } = useAuth();
  const [, navigate] = useLocation();
  const search = useSearch();
  const tabs = useMemo(() => {
    const t: [Tab, string][] = [["foryou", "For you"], ["following", "Following"], ["looks", "Popular"]];
    if (flagOn("guess")) t.push(["play", "Play"]);
    return t;
  }, []);
  const q = new URLSearchParams(search).get("tab") as Tab | null;
  const tab: Tab = tabs.some(([k]) => k === q) ? q! : "foryou";
  const setTab = (t: Tab) => navigate(t === "foryou" ? "/community" : `/community?tab=${t}`, { replace: true });
  const i = tabs.findIndex(([k]) => k === tab);

  const [me, setMe] = useState<string | null>(null);
  useEffect(() => { if (user) community.me().then((m) => setMe(m.profile?.handle ?? null)).catch(() => setMe(null)); }, [user]);

  return (
    <div className="cm" data-testid="community-page">
      {user && <header className="cm-head cm-head-r">
        {(me
          ? <Link href={`/u/${me}`} className="lib-pill dk-glass" data-testid="community-my-profile"><UserRound aria-hidden /> @{me}</Link>
          : <Link href="/me/profile" className="lib-pill dk-glass"><UserRound aria-hidden /> Set up your profile</Link>)}
      </header>}

      <div className="dk-seg cm-seg" role="tablist" aria-label="Feed" style={{ "--n": tabs.length, "--i": i } as React.CSSProperties}>
        <span className="dk-seg-i" aria-hidden="true" />
        {tabs.map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={k === tab} tabIndex={k === tab ? 0 : -1} data-testid={`community-tab-${k}`} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>

      <div role="tabpanel" aria-label={tabs[i][1]} className="cm-panel">
        {tab === "looks" ? <LooksTab /> : tab === "play" ? <PlayTab /> : <FeedTabView key={tab} tab={tab} signedIn={!!user} onFindPeople={() => setTab("foryou")} />}
      </div>

      <p className="dk-fine cm-foot">Posts are photos people chose to share. Location and camera details are removed. <Link href="/community/guidelines" className="underline">Community guidelines</Link></p>
    </div>
  );
}

function FeedTabView({ tab, signedIn, onFindPeople }: { tab: FeedTab; signedIn: boolean; onFindPeople: () => void }) {
  const [posts, setPosts] = useState<CPost[] | null>(null);
  const [cover, setCover] = useState<CPost | null>(null);
  const [more, setMore] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    if (tab === "following" && !signedIn) { setPosts([]); setMore(false); return; }
    community.feed("new", undefined, tab).then((r) => { if (alive) { setPosts(r.posts); setMore(r.posts.length === 20); } })
      .catch((e) => alive && setErr((e as Error & { status?: number }).status === 404 ? "The community needs Kinora's server. Open the live site to see it." : (e as Error).message));
    if (tab === "foryou") community.feed("top").then((r) => alive && setCover(r.posts.find((p) => p.likes > 0) ?? null)).catch(() => undefined);
    return () => { alive = false; };
  }, [tab, signedIn]);

  const loadMore = async () => {
    if (!posts?.length) return;
    const r = await community.feed("new", posts[posts.length - 1].createdAt, tab).catch(() => ({ posts: [] as CPost[] }));
    setPosts([...posts, ...r.posts]); setMore(r.posts.length === 20);
  };

  if (err) return <p className="dk-fine" role="alert">{err}</p>;
  if (posts === null) return <div className="cm-mason" aria-busy="true"><div className="cm-mcol"><div className="cm-skel" /><div className="cm-skel is-s" /></div><div className="cm-mcol"><div className="cm-skel is-s" /><div className="cm-skel" /></div></div>;
  if (!posts.length) {
    return tab === "following" ? (
      <div className="dk-empty dk-glass" data-testid="community-following-empty">
        <p className="dk-serif" style={{ fontSize: 22 }}>Nobody yet</p>
        <p className="dk-fine">{signedIn ? "Follow someone and their posts show up here." : "Log in, then follow people to see their posts here."}</p>
        {signedIn ? <button type="button" className="dk-btn-amber" onClick={onFindPeople}>Find people</button> : <Link href="/auth" className="dk-btn-amber">Log in</Link>}
      </div>
    ) : (
      <div className="dk-empty dk-glass">
        <p className="dk-serif" style={{ fontSize: 22 }}>Nothing here yet</p>
        <p className="dk-fine">Be the first: open a photo in Develop, then … → Post to community.</p>
        <Link href="/lab" className="dk-btn-amber">Develop a photo</Link>
      </div>
    );
  }
  const rest = cover ? posts.filter((p) => p.id !== cover.id) : posts;
  return (
    <>
      {cover && <Cover p={cover} />}
      <Masonry posts={rest} />
      {more && <button type="button" className="lib-more dk-glass" onClick={loadMore}>Show more</button>}
    </>
  );
}

/** The month's most-liked post, set like a magazine cover. */
function Cover({ p }: { p: CPost }) {
  const name = p.author?.displayName || (p.author?.handle ? `@${p.author.handle}` : "Someone");
  const title = (p.caption || p.lookName || "This month").split("\n")[0].slice(0, 48);
  return (
    <Link href={`/p/${p.id}`} className="cm-cover" data-testid="community-cover" aria-label={`Most liked this month: ${title}, by ${name}`}>
      <img src={mediaUrl(p.after)} alt="" decoding="async" draggable={false} />
      <span className="cm-cover-top"><span>Most liked</span><span>This month</span></span>
      <span className="dk-serif cm-cover-t">{title}</span>
      <span className="cm-cover-meta">
        {p.lookName && <span><i>Look</i>{lookCode(p.lookName)}</span>}
        <span><i>Shot by</i>{name}</span>
        <span><i>Likes</i>{p.likes}</span>
      </span>
    </Link>
  );
}

/** The looks people are posting with this month, most used first. */
function LooksTab() {
  const [rows, setRows] = useState<{ name: string; href: string | null; n: number; img: string; by: CPost["author"] }[] | null>(null);
  useEffect(() => {
    let alive = true;
    community.feed("top").then((r) => {
      const m = new Map<string, { name: string; href: string | null; n: number; img: string; by: CPost["author"] }>();
      for (const p of r.posts) {
        if (!p.lookName) continue;
        const k = p.look ?? p.lookName;
        const cur = m.get(k);
        if (cur) cur.n++;
        else m.set(k, { name: p.lookName, href: p.look ? `/look/${encodeURIComponent(`k:${p.look}`)}` : useLookHref(p), n: 1, img: p.after, by: p.author });
      }
      if (alive) setRows([...m.values()].sort((a, b) => b.n - a.n));
    }).catch(() => alive && setRows([]));
    return () => { alive = false; };
  }, []);
  if (rows === null) return <div className="cm-lgrid" aria-busy="true">{[0, 1, 2, 3].map((k) => <div key={k} className="cm-skel is-s" />)}</div>;
  return (
    <>
      {rows.length > 0 ? (
        <>
          <div className="sec-h cm-sec"><h2>In the Darkroom</h2><span className="dk-code">This month</span></div>
          <div className="cm-lgrid">
            {rows.map((r) => {
              const body = (<>
                <span className="cm-lcard-ph"><img src={mediaUrl(r.img)} alt="" loading="lazy" decoding="async" /><span className="dk-code cm-tile-code">{lookCode(r.name)}</span></span>
                <span className="cm-lcard-n">{r.name}</span>
                <span className="cm-lcard-k">{r.n} {r.n === 1 ? "post" : "posts"}{r.by?.handle ? ` · first by @${r.by.handle}` : ""}</span>
              </>);
              return r.href ? <Link key={r.name} href={r.href} className="cm-lcard dk-glass">{body}</Link> : <div key={r.name} className="cm-lcard dk-glass">{body}</div>;
            })}
          </div>
        </>
      ) : <p className="dk-fine">No looks posted this month yet.</p>}
      <Link href="/looks" className="cm-lrow dk-glass" data-testid="community-all-looks">
        <span><b>Every look</b><small>The full library, shown on your own photo</small></span><ChevronRight aria-hidden />
      </Link>
    </>
  );
}

function PlayTab() {
  return (
    <Link href="/play" className="cm-lrow dk-glass cm-play" data-testid="community-play">
      <span className="cm-play-ic"><Gamepad2 aria-hidden /></span>
      <span><b>Guess the stock</b><small>Five frames a day, the same for everyone. Name the look in ten seconds.</small></span><ChevronRight aria-hidden />
    </Link>
  );
}

