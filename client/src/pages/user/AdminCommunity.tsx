import { useEffect, useState } from "react";
import { mediaUrl, type CPost } from "@/lib/community";

type Item = { post: CPost; userId: number; banned: boolean; reports: { reason: string; at: number }[] };

/** Admin › Community moderation: reported posts first (hidden at 3 reports), then the latest posts. */
export function AdminCommunity() {
  const [d, setD] = useState<{ queue: Item[]; recent: CPost[] } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const load = () => fetch("/api/admin/community", { credentials: "include" }).then((r) => (r.ok ? r.json() : null)).then(setD).catch(() => setD(null));
  useEffect(() => { load(); }, []);
  const act = async (path: string, action: string, note: string) => {
    const r = await fetch(path, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) });
    setMsg(r.ok ? note : "That didn't work."); load();
  };
  if (!d) return null;
  return (
    <section aria-labelledby="admin-community" className="space-y-3" data-testid="admin-community">
      <h3 id="admin-community" className="k-section-title">Community moderation</h3>
      <p className="k-lede">{d.queue.length ? `${d.queue.length} reported ${d.queue.length === 1 ? "post" : "posts"} to review.` : "Nothing reported. Posts reported by 3 people are hidden until you review them."}</p>
      {msg && <p className="k-lede" role="status">{msg}</p>}
      {d.queue.map(({ post: p, userId, banned, reports }) => (
        <div key={p.id} className="flex gap-3 rounded-xl border p-3">
          <img src={mediaUrl(p.after)} alt="" className="h-24 w-24 rounded-md object-cover" />
          <div className="min-w-0 flex-1 space-y-1 text-sm">
            <p><b>@{p.author?.handle ?? "?"}</b> · {p.status}{banned ? " · banned" : ""}</p>
            <p className="truncate">{p.caption || "(no caption)"}</p>
            <p>Reports: {reports.map((r) => r.reason).join(", ")}</p>
            <div className="flex flex-wrap gap-2 pt-1">
              <button type="button" className="k-btn-line" onClick={() => act(`/api/admin/community/posts/${p.id}`, "restore", "Restored and reports cleared.")}>Keep it (restore)</button>
              <button type="button" className="k-btn-line" onClick={() => act(`/api/admin/community/posts/${p.id}`, "hide", "Hidden.")}>Hide</button>
              <button type="button" className="k-btn-line" onClick={() => act(`/api/admin/community/posts/${p.id}`, "remove", "Removed for good.")}>Remove</button>
              <button type="button" className="k-btn-line" onClick={() => act(`/api/admin/community/users/${userId}`, banned ? "unban" : "ban", banned ? "Unbanned." : "Banned from posting.")}>{banned ? "Unban" : "Ban author"}</button>
            </div>
          </div>
        </div>
      ))}
      {d.recent.length > 0 && <p className="home2-note">Latest posts: {d.recent.slice(0, 10).map((p) => `@${p.author?.handle ?? "?"}${p.status !== "live" ? ` (${p.status})` : ""}`).join(", ")}</p>}
    </section>
  );
}
