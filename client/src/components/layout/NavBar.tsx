import { Link, useLocation } from "wouter";
import { Menu, Moon, Sun } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useTheme } from "@/components/layout/ThemeProvider";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { useState } from "react";
import { isAppRoute } from "@/lib/app-routes";

const NAV_ITEMS = [
  { href: "/studio", label: "Studio", testid: "nav-studio" },
  { href: "/lab", label: "Lab", testid: "nav-lab" },
  { href: "/workflows", label: "Workflows", testid: "nav-workflows" },
  { href: "/learn", label: "Learn", testid: "nav-learn" },
  { href: "/upgrade", label: "Pricing", testid: "nav-pricing" },
];

export function NavBar() {
  const [location] = useLocation();
  const { user, logoutMutation } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [open, setOpen] = useState(false);

  // App sections render their own chrome; the marketing bar stays out of the way.
  // Auth is a focused page and carries its own wordmark. A signed-in home is an
  // app section too, and would otherwise show two sets of navigation.
  if (isAppRoute(location) || location === "/auth" || (location === "/" && user)) return null;

  return (
    <nav className="nav-instrument">
      <div className="nav-instrument-inner">
        <Link href="/" aria-label="Chroma home">
          <span className="studio-mark" data-testid="button-home">
            Chroma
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
