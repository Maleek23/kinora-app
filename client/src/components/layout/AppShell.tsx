import type { ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { Settings, LogIn, Lock, Sun, Moon } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useTheme } from "@/components/layout/ThemeProvider";
import { NAV, type NavEntry } from "@/components/layout/nav-items";
import { BackButton } from "@/components/layout/BackButton";

/** Top-level sections (tabs) have no back arrow; every page inside them does. */
const SECTION_ROOTS = ["/", "/studio", "/lab", "/looks", "/guides"];
import type { TierType } from "@shared/tiers";

interface NavItem extends NavEntry {
  testid: string;
  locked?: boolean;
}

interface NavSection {
  title: string;
  items: NavItem[];
}

interface AppShellProps {
  title: string;
  description?: string;
  /** Drop the content padding (for pages that bring their own frame, like Studio's desk). */
  flush?: boolean;
  children: ReactNode;
}

function isActive(location: string, href: string) {
  if (href === "/") return location === "/";
  // Shoot opens the camera over Develop; Develop is the page that stays current.
  if (href.includes("?")) return false;
  return location === href || location.startsWith(href + "/");
}

/**
 * The app frame: a sidebar on desktop, and on phones a slim top bar plus the
 * bottom tab bar (rendered once by the router, see BottomTabs).
 */
export function AppShell({ title, description, flush = false, children }: AppShellProps) {
  const [location] = useLocation();
  const { user, logoutMutation } = useAuth();
  const { theme, toggleTheme } = useTheme();

  const tier = (user?.tier || "free") as TierType;
  const isPro = tier === "pro";
  const showUpgrade = !!user && !isPro;

  const SECTIONS: NavSection[] = [
    {
      title: "Workspace",
      items: [
        { ...NAV.home, testid: "appnav-home" },
        { ...NAV.shoot, testid: "appnav-shoot" },
        { ...NAV.develop, testid: "appnav-lab" },
        { ...NAV.lookLab, testid: "appnav-studio" },
        { ...NAV.looks, testid: "appnav-looks" },
        { ...NAV.guides, testid: "appnav-guides" },
      ],
    },
  ];

  return (
    <div className="min-h-screen bg-background">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[220px] border-r border-border bg-background p-4 lg:block">
        <div className="flex h-full flex-col">
          <Link href="/">
            <span className="studio-mark" data-testid="appnav-logo">
              Kinora
            </span>
          </Link>

          <nav className="mt-7 flex-1 space-y-6 overflow-y-auto" aria-label="App">
            {SECTIONS.map((section) => (
              <div key={section.title}>
                <p className="dash-label">{section.title}</p>
                <div>
                  {section.items.map((item) => {
                    const active = isActive(location, item.href);
                    const Icon = item.icon;
                    return (
                      <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined} data-k-nav>
                        <span
                          data-testid={item.testid}
                          className={`group flex cursor-pointer items-start gap-2.5 rounded-[10px] px-2.5 py-2 transition-colors duration-150 ${
                            active
                              ? "bg-foreground/[0.07] text-foreground"
                              : "text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground"
                          }`}
                        >
                          <Icon className="mt-0.5 h-4 w-4 shrink-0" />
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-1.5 text-[13px] leading-none">
                              {item.label}
                              {item.locked && <Lock className="h-3 w-3" aria-label="Paid plan" />}
                            </span>
                            <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">
                              {item.hint}
                            </span>
                          </span>
                        </span>
                      </Link>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>

          <div className="mt-6 border-t border-border pt-3">
            {user ? (
              <>
                <div className="flex items-baseline justify-between gap-2 text-xs text-muted-foreground">
                  <span className="truncate" title={user.email}>{user.email}</span>
                  <span className="uppercase tracking-[0.12em]">{tier}</span>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
                  <Link href="/upgrade" className="nav-text" data-testid="appnav-pricing">
                    Plans
                  </Link>
                  <Link href="/settings" className="nav-text" data-testid="appnav-settings-side">
                    Settings
                  </Link>
                  <Link href="/help" className="nav-text" data-testid="appnav-help">
                    Help
                  </Link>
                  {(user as { isAdmin?: boolean }).isAdmin && (
                    <Link href="/admin" className="nav-text" data-testid="appnav-admin">
                      Admin
                    </Link>
                  )}
                  <button
                    type="button"
                    className="nav-text"
                    onClick={() => logoutMutation.mutate()}
                    data-testid="appnav-logout"
                  >
                    Log out
                  </button>
                </div>
              </>
            ) : (
              <Link href="/auth">
                <span className="studio-btn inline-block w-full text-center" data-testid="appnav-login">
                  Log in
                </span>
              </Link>
            )}
          </div>
        </div>
      </aside>

      <div className="lg:pl-[220px]">
        <header className="sticky top-0 z-30 border-b border-border bg-background">
          <div className="flex h-14 items-center gap-3 px-4 md:px-6">
            {SECTION_ROOTS.includes(location) ? (
              <>
                <Link href="/" className="inline-flex items-center lg:hidden" aria-label="Kinora home">
                  <span className="studio-mark">Kinora</span>
                </Link>
                <span className="h-4 w-px bg-border lg:hidden" aria-hidden="true" />
              </>
            ) : (
              <BackButton />
            )}

            <div className="min-w-0 flex-1">
              <h1 className="truncate text-[13px] font-medium leading-tight" data-testid="appnav-title">
                {title}
              </h1>
              {description && (
                <p className="hidden truncate text-xs text-muted-foreground sm:block">
                  {description}
                </p>
              )}
            </div>

            {user && (
              <span className="studio-meta hidden sm:inline" data-testid="appnav-tier">
                {tier}
              </span>
            )}
            {showUpgrade && (
              <Link href="/upgrade" className="nav-text hidden sm:inline" data-testid="appnav-upgrade">
                Upgrade
              </Link>
            )}
            <button
              type="button"
              className="studio-icon"
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              data-testid="appnav-theme"
              onClick={toggleTheme}
            >
              {theme === "dark" ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </button>
            {user ? (
              <Link href="/settings" className="hidden lg:inline-flex" aria-label="Settings">
                <span className="studio-icon" data-testid="appnav-settings">
                  <Settings className="h-3.5 w-3.5" />
                </span>
              </Link>
            ) : (
              <Link href="/auth">
                <span className="studio-btn" data-testid="appnav-login-top">
                  <LogIn className="mr-1.5 inline h-3 w-3" />
                  Log in
                </span>
              </Link>
            )}
          </div>
        </header>

        <main
          id="main"
          className={`with-bottom-tabs ${flush ? "" : "px-4 py-6 md:px-8 md:py-8"}`}
        >
          {children}
        </main>
      </div>
    </div>
  );
}

export default AppShell;
