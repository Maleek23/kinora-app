import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { Link, useLocation } from "wouter";

interface DashboardStats {
  savedPresets: number;
}

export default function Dashboard() {
  const { user } = useAuth();
  const [, navigate] = useLocation();

  const { data: stats } = useQuery<DashboardStats>({
    queryKey: ["/api/dashboard/stats"],
    enabled: !!user,
  });

  useEffect(() => {
    if (!user) {
      navigate("/auth");
    }
  }, [user, navigate]);

  if (!user) {
    return null;
  }

  const isPro = user.tier === "pro" || user.tier === "studio";
  const name = user.username || (user.email ? user.email.split("@")[0] : "colorist");

  return (
    <div className="dash-page">
      <div className="studio-section-head">
        <h2>{name}</h2>
        <span className="studio-kicker">{user.tier} plan</span>
      </div>

      <div className="studio-stats" style={{ padding: 0, marginTop: 22 }}>
        <div className="studio-stat">
          <span>Generated this month</span>
          <b>{user.conversionsThisMonth || 0}</b>
        </div>
        <div className="studio-stat">
          <span>Monthly limit</span>
          <b>{isPro ? "∞" : "3"}</b>
        </div>
        <div className="studio-stat">
          <span>Previews today</span>
          <b>{user.previewsToday || 0}</b>
        </div>
        <div className="studio-stat">
          <span>Saved LUTs</span>
          <b>{stats?.savedPresets ?? 0}</b>
        </div>
      </div>

      <div className="dash-grid">
        <section>
          <h3 className="dash-label">Actions</h3>
          <div className="studio-list">
            <Link href="/studio" className="dash-action" data-testid="card-action-generate">
              <span>
                <b>Solve a LUT</b>
                <span>Reference frame, video clip, or a matched pair.</span>
              </span>
              <em>Open studio</em>
            </Link>
            <Link href="/convert" className="dash-action" data-testid="card-action-convert">
              <span>
                <b>Convert a LUT</b>
                <span>.cube, .3dl, .lut — read one, write another.</span>
              </span>
              <em>Convert</em>
            </Link>
            {isPro ? (
              <Link href="/analyze" className="dash-action" data-testid="card-action-analyze">
                <span>
                  <b>Analyze quality</b>
                  <span>Out-of-range points, banding runs, 0–100 score.</span>
                </span>
                <em>Analyze</em>
              </Link>
            ) : (
              <Link
                href="/upgrade"
                className="dash-action"
                data-testid="card-action-analyze"
                aria-label="Analyze quality — Pro plan required"
              >
                <span>
                  <b>Analyze quality</b>
                  <span>Out-of-range points, banding runs, 0–100 score.</span>
                </span>
                <em>Pro</em>
              </Link>
            )}
            <Link href="/learn" className="dash-action" data-testid="card-action-resources">
              <span>
                <b>Read the method</b>
                <span>How the lattice is fitted and where it fails.</span>
              </span>
              <em>Learn</em>
            </Link>
          </div>
        </section>

        <aside className="dash-aside">
          <h3 className="dash-label">Usage</h3>
          <div className="studio-rows">
            <div className="studio-row">
              <span>Generated</span>
              <b>
                {user.conversionsThisMonth || 0}
                <small>/ {isPro ? "∞" : "3"}</small>
              </b>
            </div>
            <div className="studio-row">
              <span>Previews today</span>
              <b>{user.previewsToday || 0}</b>
            </div>
            <div className="studio-row">
              <span>Saved LUTs</span>
              <b>{stats?.savedPresets ?? 0}</b>
            </div>
          </div>

          {!isPro && (
            <p className="studio-note" style={{ marginTop: 16 }}>
              Free runs are 17³ and .cube only.{" "}
              <Link href="/upgrade" className="auth-inline-link">
                Compare plans
              </Link>{" "}
              for 65³ and the analyzer.
            </p>
          )}
        </aside>
      </div>
    </div>
  );
}
