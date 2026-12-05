import { useState } from "react";
import { KSheet } from "@/components/shell/KSheet";
import { REPORT_REASONS, community, type CPost } from "@/lib/community";

/**
 * The "…" sheet on a post: delete your own, or report / block someone
 * else's. Shared by the feed card and the post page.
 */
export function PostMenu({ p, open, onClose, signedIn, onGone, onBlocked, onNote }: {
  p: CPost; open: boolean; onClose: () => void; signedIn: boolean;
  onGone?: (id: string) => void; onBlocked?: (handle: string) => void; onNote: (msg: string) => void;
}) {
  const [report, setReport] = useState(false);
  const handle = p.author?.handle;
  return (
    <>
      <KSheet open={open} onOpenChange={(v) => !v && onClose()} title="Post" testId="community-post-menu">
        <div className="cm-menu">
          {p.mine ? (
            <button type="button" className="is-danger" onClick={async () => { await community.remove(p.id).catch(() => undefined); onClose(); onGone?.(p.id); }}>Delete this post</button>
          ) : (<>
            <button type="button" onClick={() => { onClose(); if (signedIn) setReport(true); else onNote("Log in to report a post."); }}>Report this post</button>
            {handle && <button type="button" onClick={async () => {
              onClose();
              if (!signedIn) { onNote("Log in to block someone."); return; }
              await community.block(handle).catch(() => undefined); onBlocked?.(handle);
            }}>Block @{handle}</button>}
          </>)}
          <button type="button" onClick={onClose}>Cancel</button>
        </div>
      </KSheet>

      <KSheet open={report} onOpenChange={setReport} eyebrow="Report" title="What's wrong with it?" description="Reports are private. Kinora reviews them, and a post reported by several people is hidden until it's checked." testId="community-report">
        <div className="cm-menu">
          {REPORT_REASONS.map(([k, label]) => (
            <button key={k} type="button" onClick={async () => {
              try { const r = await community.report(p.id, k); onNote(r.hidden ? "Thanks. It's hidden while Kinora reviews it." : "Thanks for reporting. Kinora will review it."); } catch (e) { onNote((e as Error).message); }
              setReport(false);
            }}>{label}</button>
          ))}
        </div>
      </KSheet>
    </>
  );
}
