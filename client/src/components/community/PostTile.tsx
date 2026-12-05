import { Link } from "wouter";
import { Heart } from "lucide-react";
import { mediaUrl, type CPost } from "@/lib/community";
import { lookCode } from "@/pages/lab/develop/film";
import { Avatar } from "./PostCard";

/** One photo in the feed grid. Opens the post page. */
export function PostTile({ p }: { p: CPost }) {
  const handle = p.author?.handle;
  const name = p.author?.displayName || (handle ? `@${handle}` : "Someone");
  return (
    <Link href={`/p/${p.id}`} className="cm-tile" data-testid="community-tile" aria-label={`${p.caption || "Photo"} by ${name}`}>
      <span className="cm-tile-ph" style={{ aspectRatio: `${p.width} / ${Math.min(p.height, p.width * 1.5)}` }}>
        <img src={mediaUrl(p.after)} alt="" loading="lazy" decoding="async" draggable={false} />
        {p.lookName && <span className="dk-code cm-tile-code">{lookCode(p.lookName)}</span>}
      </span>
      <span className="cm-tile-meta">
        <Avatar url={p.author?.avatarUrl ?? null} label={name} size={20} />
        <span className="cm-tile-who">{handle ? `@${handle}` : name}</span>
        {p.likes > 0 && <span className="cm-tile-likes"><Heart aria-hidden />{p.likes}</span>}
      </span>
    </Link>
  );
}

/** Two columns, filled alternately so new pages add to the bottom of both. */
export function Masonry({ posts }: { posts: CPost[] }) {
  const cols: CPost[][] = [[], []];
  posts.forEach((p, i) => cols[i % 2].push(p));
  return (
    <div className="cm-mason">
      {cols.map((c, i) => <div key={i} className="cm-mcol">{c.map((p) => <PostTile key={p.id} p={p} />)}</div>)}
    </div>
  );
}
