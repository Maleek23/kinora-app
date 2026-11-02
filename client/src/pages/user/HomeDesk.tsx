import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Download } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { CREATE_CTA, NAV } from "@/components/layout/nav-items";

interface DashboardStats {
  savedPresets: number;
}

interface SavedLut {
  id: number;
  name: string;
  format: string;
  folder?: string | null;
  createdAt: string;
}

/**
 * Signed-in Home: usage, saved LUTs and the ways in. (This absorbed the old
 * Dashboard; /dashboard now redirects here.) Rendered inside the app shell.
 */
export default function HomeDesk() {
  const { user } = useAuth();

  const { data: stats } = useQuery<DashboardStats>({
    queryKey: ["/api/dashboard/stats"],
    enabled: !!user,
  });

  const { data: saved, isLoading: savedLoading } = useQuery<SavedLut[]>({
    queryKey: ["/api/presets"],
    enabled: !!user,
  });

  useEffect(() => {
    document.title = "Chroma — home";
    return () => {
      document.title = "Chroma";
    };
  }, []);

  if (!user) return null;

  const isPro = user.tier === "pro" || user.tier === "studio";
  const isCreator = isPro || user.tier === "creator";
  const generated = user.conversionsThisMonth || 0;
  const savedList = Array.isArray(saved) ? saved : [];
  const savedCount = stats?.savedPresets ?? savedList.length;

  const today = new Date().toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

  return (
    <div className="dash-page">
      <div className="home-top">
        <header className="home-head">
          <div className="home-meta">
            <span>{user.tier} plan</span>
            <span>{today}</span>
          </div>
          <h2 className="home-title">Start with a reference.</h2>
          <p className="home-sub">
            Give Chroma an image whose colour you like — one still, a clip, or a
            before/after pair of the same shot. The pair gives a measured match;
            a single image gives an approximate look.
          </p>
          <div className="home-actions">
            <Link href="/studio?source=image">
              <span className="studio-btn" data-testid="home-open-studio">
                {CREATE_CTA}
              </span>
            </Link>
            <Link href="/lab" className="nav-text" data-testid="home-open-lab">
              Edit a photo
            </Link>
          </div>
        </header>

        <aside className="home-session">
          <h3 className="dash-label">This month</h3>
          <div className="studio-rows" data-testid="home-usage">
            <div className="studio-row">
              <span>LUTs created</span>
              <b>
                {generated}
                <small>/ {isPro ? "∞" : "3"}</small>
              </b>
            </div>
            <div className="studio-row">
              <span>Previews today</span>
              <b>{user.previewsToday || 0}</b>
            </div>
            <div className="studio-row">
              <span>Saved LUTs</span>
              <b>{savedCount}</b>
            </div>
          </div>

          <div className="home-aside-links">
            <Link href={NAV.convert.href} className="nav-text">
              Convert a LUT
            </Link>
            {isPro ? (
              <Link href={NAV.check.href} className="nav-text">
                {NAV.check.label}
              </Link>
            ) : (
              <Link href="/upgrade" className="nav-text">
                {NAV.check.label} — Pro
              </Link>
            )}
          </div>

          {!isPro && (
            <p className="studio-note" style={{ marginTop: 16 }}>
              Free runs are 17³ and .cube only.{" "}
              <Link href="/upgrade" className="auth-inline-link">
                Compare plans
              </Link>{" "}
              for 65³ and the checker.
            </p>
          )}
        </aside>
      </div>

      <section className="home-ways">
        <h3 className="dash-label">Ways in</h3>
        <div className="studio-list">
          <Link
            href="/studio?source=image"
            className="dash-action home-way"
            data-testid="home-way-image"
          >
            <span className="home-num">01</span>
            <span>
              <b>Single image</b>
              <span>Quick look from one image. An approximation.</span>
            </span>
            <em>Free</em>
          </Link>

          <Link
            href={isCreator ? "/studio?source=video" : "/upgrade"}
            className="dash-action home-way"
            data-testid="home-way-video"
          >
            <span className="home-num">02</span>
            <span>
              <b>Video clip</b>
              <span>Average look across a clip, merged into one LUT.</span>
            </span>
            <em>Creator+</em>
          </Link>

          <Link
            href={isCreator ? "/studio?source=pair" : "/upgrade"}
            className="dash-action home-way"
            data-testid="home-way-pair"
          >
            <span className="home-num">03</span>
            <span>
              <b>Before / after</b>
              <span>Most accurate: same shot before &amp; after, measured in ΔE00.</span>
            </span>
            <em>Creator+</em>
          </Link>
        </div>
      </section>

      <section className="home-ways" aria-labelledby="home-saved">
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="dash-label" id="home-saved">
            Saved LUTs · {savedCount}
          </h3>
          {savedList.length > 0 && (
            <Link href={NAV.convert.href} className="nav-text">
              Convert one
            </Link>
          )}
        </div>
        {savedLoading ? (
          <p className="studio-note">Loading…</p>
        ) : savedList.length === 0 ? (
          <p className="studio-note" data-testid="home-saved-empty">
            No saved LUTs yet — LUTs saved to your account show up here.{" "}
            <Link href="/studio" className="auth-inline-link">
              {CREATE_CTA}
            </Link>
            .
          </p>
        ) : (
          <div className="studio-list" data-testid="home-saved-list">
            {savedList.slice(0, 8).map((p) => (
              <a
                key={p.id}
                href={`/api/presets/${p.id}/download`}
                className="dash-action"
                data-testid={`home-saved-${p.id}`}
              >
                <span>
                  <b>{p.name}</b>
                  <span>
                    .{p.format}
                    {p.folder ? ` · ${p.folder}` : ""} ·{" "}
                    {new Date(p.createdAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short" })}
                  </span>
                </span>
                <em className="inline-flex items-center gap-1">
                  <Download className="h-3 w-3" /> Download
                </em>
              </a>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
