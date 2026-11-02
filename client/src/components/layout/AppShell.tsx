import { useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import {
  Aperture, Wand2,
  LayoutDashboard,
  RefreshCw,
  BarChart3,
  Zap,
  Clapperboard,
  BookOpen,
  Crown,
  Settings,
  LogOut,
  LogIn,
  Menu,
  Lock,
  Sun,
  Moon,
  Home as HomeIcon,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { useAuth } from "@/hooks/use-auth";
import { useTheme } from "@/components/layout/ThemeProvider";
import { canUseAnalyzer, canUseOptimizer } from "@shared/tiers";
import type { TierType } from "@shared/tiers";

interface NavItem {
  href: string;
  label: string;
  hint: string;
  icon: LucideIcon;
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
  children: ReactNode;
}

export function AppShell({ title, description, children }: AppShellProps) {
  const [location] = useLocation();
  const { user, logoutMutation } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [open, setOpen] = useState(false);

  const tier = (user?.tier || "free") as TierType;
  const isPro = tier === "pro" || tier === "studio";
  const showUpgrade = !!user && !isPro;

  const SECTIONS: NavSection[] = [
    {
      title: "Workspace",
      items: [
        { href: "/", label: "Home", hint: "Start here", icon: HomeIcon, testid: "appnav-home" },
        { href: "/studio", label: "Studio", hint: "Create a LUT", icon: Wand2, testid: "appnav-studio" },
        { href: "/lab", label: "Lab", hint: "Photo & video", icon: Aperture, testid: "appnav-lab" },
        { href: "/dashboard", label: "Dashboard", hint: "Usage & saved", icon: LayoutDashboard, testid: "appnav-dashboard" },
      ],
    },
    {
      title: "Utilities",
      items: [
        { href: "/convert", label: "Convert", hint: "Reformat a LUT", icon: RefreshCw, testid: "appnav-convert" },
        { href: "/analyze", label: "Analyze", hint: "Band & range scan", icon: BarChart3, testid: "appnav-analyze", locked: !canUseAnalyzer(tier) },
        { href: "/optimize", label: "Optimize", hint: "Fix bad points", icon: Zap, testid: "appnav-optimize", locked: !canUseOptimizer(tier) },
      ],
    },
    {
      title: "Reference",
      items: [
        { href: "/workflows", label: "Workflows", hint: "Editor recipes", icon: Clapperboard, testid: "appnav-workflows" },
        { href: "/learn", label: "Learn", hint: "Colour science", icon: BookOpen, testid: "appnav-learn" },
        { href: "/upgrade", label: "Pricing", hint: "Plans & limits", icon: Crown, testid: "appnav-pricing" },
      ],
    },
  ];

  const SidebarBody = ({ onNavigate }: { onNavigate: () => void }) => (
    <div className="flex h-full flex-col">
      <Link href="/" onClick={onNavigate}>
        <span className="studio-mark" data-testid="appnav-logo">
          Chroma
        </span>
      </Link>

      <nav className="mt-7 flex-1 space-y-6 overflow-y-auto">
        {SECTIONS.map((section) => (
          <div key={section.title}>
            <p className="dash-label">{section.title}</p>
            <div>
              {section.items.map((item) => {
                const active = location === item.href;
                const Icon = item.icon;
                return (
                  <Link key={item.href} href={item.href} onClick={onNavigate}>
                    <span
                      data-testid={item.testid}
                      className={`group flex cursor-pointer items-start gap-2.5 border-l-2 py-2 pl-2.5 pr-2 transition-colors ${
                        active
                          ? "border-primary text-foreground"
                          : "border-transparent text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5 text-[13px] leading-none">
                          {item.label}
                          {item.locked && <Lock className="h-3 w-3" />}
                        </span>
                        <span className="mt-1 block truncate font-mono text-[9px] uppercase tracking-[0.1em] text-muted-foreground">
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
            <div className="flex items-baseline justify-between gap-2 font-mono text-[9px] uppercase tracking-[0.12em] text-muted-foreground">
              <span className="truncate">{user.username || "Colorist"}</span>
              <span>{tier}</span>
            </div>
            <button
              type="button"
              className="nav-text mt-2"
              onClick={() => logoutMutation.mutate()}
              data-testid="appnav-logout"
            >
              Log out
            </button>
          </>
        ) : (
          <Link href="/auth" onClick={onNavigate}>
            <span className="studio-btn inline-block w-full text-center" data-testid="appnav-login">
              Sign in
            </span>
          </Link>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-background">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[220px] border-r border-border bg-background p-4 lg:block">
        <SidebarBody onNavigate={() => {}} />
      </aside>

      <div className="lg:pl-[220px]">
        <header className="sticky top-0 z-30 border-b border-border bg-background">
          <div className="flex h-14 items-center gap-3 px-4 md:px-6">
            <Sheet open={open} onOpenChange={setOpen}>
              <SheetTrigger asChild>
                <button
                  type="button"
                  className="studio-icon lg:hidden"
                  data-testid="appnav-menu"
                  aria-label="Open navigation menu"
                >
                  <Menu className="h-4 w-4" />
                </button>
              </SheetTrigger>
              <SheetContent side="left" className="w-[260px] p-4">
                <SidebarBody onNavigate={() => setOpen(false)} />
              </SheetContent>
            </Sheet>

            <div className="min-w-0 flex-1">
              <h1 className="truncate text-[13px] font-medium leading-tight" data-testid="appnav-title">
                {title}
              </h1>
              {description && (
                <p className="truncate font-mono text-[9px] uppercase tracking-[0.1em] text-muted-foreground">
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
              <Link href="/upgrade" className="nav-text" data-testid="appnav-upgrade">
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
              <>
                <Link href="/settings">
                  <span className="studio-icon" data-testid="appnav-settings" aria-label="Settings">
                    <Settings className="h-3.5 w-3.5" />
                  </span>
                </Link>
                <button
                  type="button"
                  className="studio-icon"
                  aria-label="Log out"
                  data-testid="appnav-logout"
                  onClick={() => logoutMutation.mutate()}
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </>
            ) : (
              <Link href="/auth">
                <span className="studio-btn" data-testid="appnav-login-top">
                  <LogIn className="mr-1.5 inline h-3 w-3" />
                  Sign in
                </span>
              </Link>
            )}
          </div>
        </header>

        <main id="main" className="px-4 py-6 md:px-8 md:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}

export default AppShell;
