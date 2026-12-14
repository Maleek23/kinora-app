import { Link, useLocation } from "wouter";
import { Menu, Moon, Sun } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useTheme } from "@/components/layout/ThemeProvider";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { useState } from "react";
import { isAppRoute, isPublicAppRoute } from "@/lib/app-routes";
import { NAV } from "@/components/layout/nav-items";
import { BackButton } from "@/components/layout/BackButton";

const NAV_ITEMS = [
  { href: NAV.shoot.href, label: NAV.shoot.label, testid: "nav-shoot" },
  { href: NAV.develop.href, label: NAV.develop.label, testid: "nav-lab" },
  { href: NAV.lookLab.href, label: NAV.lookLab.label, testid: "nav-studio" },
  { href: NAV.looks.href, label: NAV.looks.label, testid: "nav-looks" },
  { href: NAV.guides.href, label: NAV.guides.label, testid: "nav-workflows" },
  { href: NAV.plans.href, label: NAV.plans.label, testid: "nav-pricing" },
  { href: NAV.help.href, label: NAV.help.label, testid: "nav-help" },
];

export function NavBar() {
  const [location] = useLocation();
  const { user, isLoading, logoutMutation } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [open, setOpen] = useState(false);

  // Signed in, every product page lives in the app shell, so the marketing bar
  // steps aside (also while auth is still loading, to avoid a flash of it).
  // Develop (/lab) is an app section even signed out, with its own header and
  // tab bar. Auth is a focused page and carries its own wordmark.
  if (
    location === "/auth" ||
    // The Darkroom landing (/) and onboarding (/start) carry their own header
    location === "/" ||
    location === "/start" ||
    // A Look page (L3) is a full-screen photo page with its own back button
    location.startsWith("/look/") ||
    // Trip (L3) and Guess the stock bring their own headers
    location.startsWith("/trip/") || location === "/map" || location === "/play" ||
    // Plans (L4) is full screen too
    location === "/upgrade" ||
    isPublicAppRoute(location) ||
    ((user || isLoading) && isAppRoute(location))
  ) {
    return null;
  }

  return (
    <nav className={"nav-instrument" + (!user && (location === "/" || location === "/welcome") ? " nav-film" : "")}>
      <div className="nav-instrument-inner">
        {location !== "/" && <BackButton />}
        <Link href="/" aria-label="Kinora home">
          <span className="studio-mark" data-testid="button-home">
            Kinora
          </span>
        </Link>

        <div className="nav-links">
          {NAV_ITEMS.map((item) => (
            <Link key={item.href} href={item.href} data-testid={item.testid}>
              {item.label}
            </Link>
          ))}
        </div>

        <span className="flex-1" />

        {user && <span className="studio-meta hidden sm:inline">{user.tier}</span>}

        <button
          type="button"
          className="studio-icon"
          onClick={toggleTheme}
          aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
          data-testid="nav-theme"
        >
          {theme === "dark" ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
        </button>

        {user ? (
          <div className="hidden items-center gap-5 md:flex">
            <Link href="/settings" className="nav-text" data-testid="button-settings">
              Settings
            </Link>
            <button
              type="button"
              className="nav-text"
              onClick={() => logoutMutation.mutate()}
              data-testid="button-logout"
            >
              Log out
            </button>
          </div>
        ) : (
          <Link href="/auth" className="studio-btn hidden md:inline-block" data-testid="button-login">
            Log in
          </Link>
        )}

        <div className="flex items-center gap-2 md:hidden">
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <button type="button" className="studio-icon" aria-label="Open menu" data-testid="button-mobile-menu">
                <Menu className="h-4 w-4" />
              </button>
            </SheetTrigger>
            <SheetContent side="right" className="w-[260px]">
              <div className="mt-10 flex flex-col gap-1">
                {NAV_ITEMS.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setOpen(false)}
                    className="py-2 text-sm"
                    data-testid={item.testid}
                  >
                    {item.label}
                  </Link>
                ))}
                <div className="my-4 h-px bg-border" />
                {user ? (
                  <>
                    <Link href="/settings" onClick={() => setOpen(false)} className="py-2 text-sm">
                      Settings
                    </Link>
                    <button
                      type="button"
                      className="py-2 text-left text-sm"
                      onClick={() => {
                        logoutMutation.mutate();
                        setOpen(false);
                      }}
                      data-testid="button-logout"
                    >
                      Log out
                    </button>
                  </>
                ) : (
                  <Link href="/auth" onClick={() => setOpen(false)} className="studio-btn text-center">
                    Log in
                  </Link>
                )}
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </nav>
  );
}
