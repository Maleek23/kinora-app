import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { ago, community, mediaUrl, type Note } from "@/lib/community";
import { Avatar } from "@/components/community/PostCard";
import { KSheet } from "./KSheet";
import { IconBell, IconSearch } from "./icons";

/**
 * Top-right global actions (IA-SPEC level L0): search and the inbox.
 * Search opens the looks catalog with its search field focused. The inbox
 * shows likes on your posts and new followers; a dot means something's new.
 */
export function GlobalActions() {
  const [, navigate] = useLocation();
  const { user } = useAuth();
  const [inbox, setInbox] = useState(false);
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    if (!user) { setNotes(null); setUnread(0); return; }
    let alive = true;
    community.notes().then((r) => { if (alive) { setNotes(r.items); setUnread(r.unread); } }).catch(() => undefined);
    return () => { alive = false; };
  }, [user]);

  const open = () => {
    setInbox(true);
    if (!user) return;
    community.notes().then((r) => { setNotes(r.items); if (r.unread) community.readNotes().then(() => setUnread(0)).catch(() => undefined); }).catch(() => undefined);
  };
  const followBack = async (n: Note) => {
    if (!n.actor.handle) return;
    setNotes((l) => l?.map((x) => (x.actor.handle === n.actor.handle ? { ...x, actor: { ...x.actor, followed: true } } : x)) ?? l);
    await community.follow(n.actor.handle, true).catch(() => undefined);
  };

  return (
    <div className="dk-gacts">
      <button type="button" className="dk-ibtn dk-glass" aria-label="Search looks" data-testid="gact-search" onClick={() => navigate("/looks?find=1")}>
        <IconSearch />
      </button>
      <button type="button" className="dk-ibtn dk-glass dk-bell" aria-label={unread ? `Inbox, ${unread} new` : "Inbox"} data-testid="gact-inbox" onClick={open}>
        <IconBell />
        {unread > 0 && <span className="dk-bell-dot" aria-hidden="true" />}
      </button>
      <KSheet open={inbox} onOpenChange={setInbox} eyebrow="Inbox" title={notes?.length ? "Activity" : "Nothing new"} testId="inbox-sheet">
        {user && notes && notes.length > 0 ? (
          <ul className="cm-notes" data-testid="inbox-list">
            {notes.map((n) => {
              const who = n.actor.displayName || (n.actor.handle ? `@${n.actor.handle}` : "Someone");
              return (
                <li key={n.id} className={n.read ? undefined : "is-new"}>
                  <Link href={n.actor.handle ? `/u/${n.actor.handle}` : "/community"} onClick={() => setInbox(false)} className="cm-note-av"><Avatar url={n.actor.avatarUrl} label={who} size={36} /></Link>
                  <p><b>{who}</b> {n.kind === "like" ? "liked your post." : "started following you."} <time>{ago(n.at)}</time></p>
                  {n.post
                    ? <Link href={`/p/${n.post.id}`} onClick={() => setInbox(false)} className="cm-note-ph" aria-label="Open the post"><img src={mediaUrl(n.post.after)} alt="" loading="lazy" /></Link>
                    : n.kind === "follow" && !n.actor.followed && n.actor.handle
                      ? <button type="button" className="dk-btn-amber cm-note-btn" onClick={() => followBack(n)}>Follow back</button>
                      : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="dk-empty dk-glass">
            <p className="dk-fine" style={{ fontSize: 13 }}>
              {user
                ? "Likes on your posts and new followers show up here. Your edits and exports stay in your Library."
                : "Log in to see likes on your posts and new followers. Your edits and exports stay in your Library."}
            </p>
          </div>
        )}
      </KSheet>
    </div>
  );
}

export default GlobalActions;
