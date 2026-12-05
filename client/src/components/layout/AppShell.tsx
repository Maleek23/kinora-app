import type { ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { LogIn } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { BackButton } from "@/components/layout/BackButton";
import { GlobalActions } from "@/components/shell/GlobalActions";
import { readFirstRun } from "@/lib/firstrun";
import { SAMPLES, VIBE } from "@/pages/onboarding/samples";

/** The photo behind every page, blurred to colour (the prototype's "milky glass
 *  over blurred film"): the first look picked in "Pick your vibe", else the dunes at dusk. */
function backdropSrc(): string {
  let top: string | undefined;
  try { top = readFirstRun().vibe[0]; } catch { /* first run not stored yet */ }
  const scene = VIBE.find(([, l]) => l === top)?.[0] ?? "dunes";
  return SAMPLES[scene].src;
}

/** Tab roots have no back arrow; every page inside them does. */
const TAB_ROOTS = ["/", "/looks", "/library", "/me"];

interface AppShellProps {
  title: string;
  description?: string;
  /** Drop the content padding (for pages that bring their own frame, like Studio's desk). */
  flush?: boolean;
  children: ReactNode;
}

/**
 * The Darkroom app frame: a sticky header (wordmark or back, the page title,
 * search and the lab inbox) over the page. Navigation is the tab bar, which
 * the router renders once (components/shell/TabBar): a pill at the bottom on
 * phones and tablets, a left rail on wide screens.
 */
export function AppShell({ title, description, flush = false, children }: AppShellProps) {
  const [location] = useLocation();
  const { user } = useAuth();
  const isRoot = TAB_ROOTS.includes(location);

  return (
    <div className="min-h-screen">
      <div className="dk-bd" aria-hidden="true"><img src={backdropSrc()} alt="" /></div>
      <header className="dk-header" data-testid="app-header">
        <div className="dk-header-row">
          {isRoot ? null : <BackButton />}
          <div className="dk-header-title">
            {isRoot && location === "/" ? (
              <span className="dk-wordmark" aria-label="Kinora darkroom">KINORA<span>darkroom</span></span>
            ) : (
              <>
                <h1 data-testid="appnav-title">{title}</h1>
                {description && <p>{description}</p>}
              </>
            )}
          </div>
          <GlobalActions />
          {!user && (
            <Link href="/auth" className="dk-signin dk-glass" data-testid="appnav-login-top">
              <LogIn className="h-4 w-4" aria-hidden="true" /> Log in
            </Link>
          )}
        </div>
      </header>

      <main
        id="main"
        className={`with-bottom-tabs ${flush ? "" : "dk-scr-in mx-auto w-full max-w-[1280px] px-[max(16px,env(safe-area-inset-left))] py-5 md:px-8 md:py-8"}`}
      >
        {children}
      </main>
    </div>
  );
}

export default AppShell;
