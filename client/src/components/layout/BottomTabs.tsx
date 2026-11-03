import { useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { Camera, Home as HomeIcon, Moon, Sun, User, Wand2, Aperture, LogIn, LogOut, Settings } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { useAuth } from "@/hooks/use-auth";
import { useTheme } from "@/components/layout/ThemeProvider";
import { NAV, type NavEntry } from "@/components/layout/nav-items";

interface Tab {
  key: string;
  label: string;
  href?: string;
  icon: LucideIcon;
  active: boolean;
}

/** Paths reached from the You sheet, so the You tab reads as current there. */
const YOU_PATHS = ["/settings", "/upgrade", "/convert", "/analyze", "/optimize", "/workflows", "/learn"];

function under(location: string, href: string) {
  return location === href || location.startsWith(href + "/");
}

/**
 * Phone navigation (below lg): five thumb-sized tabs, fixed to the bottom
 * with safe-area padding. The desktop sidebar covers the same ground.
 */
export function BottomTabs() {
  const [location] = useLocation();
  const search = useSearch();
  const [youOpen, setYouOpen] = useState(false);

  const cameraOn = under(location, "/lab") && new URLSearchParams(search).get("camera") === "1";
  const onYouPath = YOU_PATHS.some((p) => under(location, p));

  const tabs: Tab[] = [
    { key: "home", label: "Home", href: "/", icon: HomeIcon, active: location === "/" && !youOpen },
    { key: "shoot", label: "Shoot", href: "/lab?camera=1", icon: Camera, active: cameraOn && !youOpen },
    { key: "develop", label: "Develop", href: "/lab", icon: Aperture, active: under(location, "/lab") && !cameraOn && !youOpen },
    { key: "looklab", label: "Look Lab", href: "/studio", icon: Wand2, active: under(location, "/studio") && !youOpen },
    { key: "you", label: "You", icon: User, active: youOpen || onYouPath },
  ];

  const itemClass = (active: boolean) =>
    `bottom-tab ${active ? "is-active" : ""}`;

  return (
    <>
      <nav className="bottom-tabs lg:hidden" aria-label="Main" data-testid="bottom-tabs">
        {tabs.map((t) => {
          const Icon = t.icon;
          const body = (
            <>
              <Icon className="h-5 w-5" aria-hidden="true" />
              <span>{t.label}</span>
            </>
          );
          if (!t.href) {
            return (
              <button
                key={t.key}
                type="button"
                className={itemClass(t.active)}
                aria-current={t.active ? "page" : undefined}
                aria-haspopup="dialog"
                aria-expanded={youOpen}
                onClick={() => setYouOpen(true)}
                data-testid={`bottom-tab-${t.key}`}
              >
                {body}
              </button>
            );
          }
          return (
            <Link
              key={t.key}
              href={t.href}
              className={itemClass(t.active)}
              aria-current={t.active ? "page" : undefined}
              data-testid={`bottom-tab-${t.key}`}
            >
              {body}
            </Link>
          );
        })}
      </nav>
      <YouSheet open={youOpen} onOpenChange={setYouOpen} />
    </>
  );
}

function YouSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const { user, logoutMutation } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const close = () => onOpenChange(false);

  const Row = ({ item, testid }: { item: NavEntry; testid: string }) => {
    const Icon = item.icon;
    return (
      <Link href={item.href} onClick={close} className="you-row" data-testid={testid}>
        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <b>{item.label}</b>
          <span>{item.hint}</span>
        </span>
      </Link>
    );
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="max-h-[85vh] overflow-y-auto rounded-none p-0 pb-[max(16px,env(safe-area-inset-bottom))]"
        data-testid="you-sheet"
      >
        <SheetHeader className="border-b border-border px-4 py-4 text-left">
          <SheetTitle className="text-[15px] font-medium">You</SheetTitle>
          <SheetDescription className="truncate text-xs">
            {user ? `${user.email} · ${user.tier}` : "Not signed in — Shoot and Develop work without an account"}
          </SheetDescription>
        </SheetHeader>

        <div className="px-4">
          <p className="dash-label" style={{ marginTop: 16 }}>Account</p>
          <Row item={NAV.plans} testid="you-plans" />
          {user && (
            <Link href="/settings" onClick={close} className="you-row" data-testid="you-settings">
              <Settings className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <b>Settings</b>
                <span>Account, profile and preferences</span>
              </span>
            </Link>
          )}

          <p className="dash-label" style={{ marginTop: 20 }}>LUT tools</p>
          <Row item={NAV.convert} testid="you-convert" />
          <Row item={NAV.check} testid="you-check" />
          <Row item={NAV.repair} testid="you-repair" />

          <p className="dash-label" style={{ marginTop: 20 }}>Guides</p>
          <Row item={NAV.guides} testid="you-guides" />
          <Row item={NAV.learn} testid="you-learn" />

          <div className="mt-5 flex items-center gap-3 border-t border-border pt-4">
            <button
              type="button"
              className="studio-btn-ghost min-h-[44px] items-center gap-2 whitespace-nowrap"
              style={{ display: "inline-flex" }}
              onClick={toggleTheme}
              data-testid="you-theme"
            >
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              {theme === "dark" ? "Light mode" : "Dark mode"}
            </button>
            <span className="flex-1" />
            {user ? (
              <button
                type="button"
                className="studio-btn-ghost min-h-[44px] items-center gap-2 whitespace-nowrap"
              style={{ display: "inline-flex" }}
                onClick={() => {
                  logoutMutation.mutate();
                  close();
                }}
                data-testid="you-logout"
              >
                <LogOut className="h-4 w-4" /> Log out
              </button>
            ) : (
              <Link
                href="/auth"
                onClick={close}
                className="studio-btn min-h-[44px] items-center gap-2 whitespace-nowrap"
                style={{ display: "inline-flex" }}
                data-testid="you-login"
              >
                <LogIn className="h-4 w-4" /> Sign in
              </Link>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

export default BottomTabs;
