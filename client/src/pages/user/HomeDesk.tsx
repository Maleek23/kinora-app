import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import { AppShell } from "@/components/layout/AppShell";
import { useAuth } from "@/hooks/use-auth";

interface DashboardStats {
  savedPresets: number;
}

/** What the instrument actually measured on its reference set. */
const REFERENCE = [
  { label: "Mean ΔE00", value: "2.66", note: "" },
  { label: "p95", value: "6.59", note: "" },
  { label: "Maximum", value: "77.50", note: "" },
  { label: "Reproduced", value: "48–83", note: "%" },
];

export default function HomeDesk() {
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

  useEffect(() => {
    document.title = "Chroma — home";
    return () => {
      document.title = "Chroma";
    };
  }, []);

  if (!user) {
    return null;
  }

  const isPro = user.tier === "pro" || user.tier === "studio";
  const isCreator = isPro || user.tier === "creator";
  const generated = user.conversionsThisMonth || 0;

  const today = new Date().toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

  return (
    <AppShell title="Home" description="Orientation and the three ways in">
      <div className="dash-page">
        <div className="home-top">
          <header className="home-head">
            <div className="home-meta">
              <span>Colour instrument</span>
              <span>{today}</span>
            </div>
            <h2 className="home-title">Start with a reference.</h2>
            <p className="home-sub">
              Give Chroma something to match — one still, a clip, or a matched
              before/after pair. The pair is the only solve that can be measured
              against the frame it came from.
            </p>
            <div className="home-actions">
              <Link href="/studio?source=image">
                <span className="studio-btn" data-testid="home-open-studio">
                  Open studio
                </span>
              </Link>
              <Link href="/learn" className="nav-text">
                Read the method
              </Link>
            </div>
          </header>

          <aside className="home-session">
            <h3 className="dash-label">This session</h3>
            <div className="studio-rows">
              <div className="studio-row">
                <span>Plan</span>
                <b className="home-plan">{user.tier}</b>
              </div>
              <div className="studio-row">
                <span>Generated</span>
                <b>
                  {generated}
                  <small>/ {isPro ? "∞" : "3"}</small>
                </b>
              </div>
              <div className="studio-row">
                <span>Saved LUTs</span>
                <b>{stats?.savedPresets ?? 0}</b>
              </div>
            </div>

            <div className="home-aside-links">
              <Link href="/dashboard" className="nav-text">
                Open dashboard
              </Link>
              <Link href="/convert" className="nav-text">
                Convert a LUT
              </Link>
              {isPro ? (
                <Link href="/analyze" className="nav-text">
                  Analyze quality
                </Link>
              ) : (
                <Link href="/upgrade" className="nav-text">
                  Upgrade for the analyzer
                </Link>
              )}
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
                <b>Single frame</b>
                <span>A still, reduced to a 17³–65³ lattice. An approximation.</span>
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
                <span>Frames sampled across the clip, then merged into one LUT.</span>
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
                <span>A matched pair, solved and measured in ΔE00.</span>
              </span>
              <em>Creator+</em>
            </Link>
          </div>

          <div className="home-strip" aria-label="Reference set">
            {REFERENCE.map((stat) => (
              <div className="home-stat" key={stat.label}>
                <span>{stat.label}</span>
                <b>
                  {stat.value}
                  {stat.note && <small>{stat.note}</small>}
                </b>
              </div>
            ))}
          </div>
          <p className="studio-note" style={{ marginTop: 10 }}>
            Measured in-sample on four reference grades at 65³. Expect more
            residual on new footage —{" "}
            <Link href="/learn" className="auth-inline-link">
              how this is measured
            </Link>
            .
          </p>
        </section>
      </div>
    </AppShell>
  );
}
