// Reference: blueprint:javascript_auth_all_persistance
import { useAuth } from "@/hooks/use-auth";
import { Loader2 } from "lucide-react";
import { Redirect, Route } from "wouter";
import { AppShell } from "@/components/layout/AppShell";

export function Spinner() {
  return (
    <div className="flex items-center justify-center min-h-screen">
      <Loader2 className="h-8 w-8 animate-spin text-border" />
    </div>
  );
}

/** "/auth?next=<where the user was going>", so sign-in returns them there. */
function authRedirectFor(path: string): string {
  const here =
    typeof window !== "undefined" ? window.location.pathname + window.location.search : path;
  return `/auth?next=${encodeURIComponent(here || path)}`;
}

export function ProtectedRoute({
  path,
  component: Component,
}: {
  path: string;
  component: () => React.JSX.Element | null;
}) {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return (
      <Route path={path}>
        <Spinner />
      </Route>
    );
  }

  if (!user) {
    return (
      <Route path={path}>
        <Redirect to={authRedirectFor(path)} />
      </Route>
    );
  }

  return <Route path={path} component={Component} />;
}

/**
 * Authenticated app route: requires login AND renders inside the persistent
 * app shell (sidebar + topbar on desktop, bottom tabs on phones), so every
 * product section shares one frame.
 */
export function AppRoute({
  path,
  component: Component,
  title,
  description,
  flush = false,
}: {
  path: string;
  component: () => React.JSX.Element | null;
  title: string;
  description?: string;
  /** Drop the shell's content padding (Studio's desk brings its own frame). */
  flush?: boolean;
}) {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return (
      <Route path={path}>
        <Spinner />
      </Route>
    );
  }

  if (!user) {
    return (
      <Route path={path}>
        <Redirect to={authRedirectFor(path)} />
      </Route>
    );
  }

  return (
    <Route path={path}>
      <AppShell title={title} description={description} flush={flush}>
        <Component />
      </AppShell>
    </Route>
  );
}

/**
 * Public route that joins the app shell once someone is signed in, so a
 * signed-in user never drops back to the marketing navigation.
 */
export function ShellRoute({
  path,
  component: Component,
  title,
  description,
  flush = false,
}: {
  path: string;
  component: () => React.JSX.Element | null;
  title: string;
  description?: string;
  flush?: boolean;
}) {
  const { user, isLoading } = useAuth();

  return (
    <Route path={path}>
      {isLoading ? (
        <Spinner />
      ) : user ? (
        <AppShell title={title} description={description} flush={flush}>
          <Component />
        </AppShell>
      ) : (
        <Component />
      )}
    </Route>
  );
}
