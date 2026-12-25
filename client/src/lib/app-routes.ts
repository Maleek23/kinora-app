/**
 * Routes that render inside the authenticated app shell (sidebar on desktop,
 * bottom tabs on phones) for signed-in users. "/" is matched exactly.
 */
export const APP_ROUTE_PREFIXES = [
  "/",
  "/studio",
  "/dashboard",
  "/settings",
  "/convert",
  "/analyze",
  "/optimize",
  "/workflows",
  "/learn",
  "/upgrade",
  "/lab",
  "/develop",
  "/shoot",
  "/look-lab",
  "/looks",
  "/guides",
  "/admin",
  "/downloads",
  "/purchase",
  "/library",
  "/me",
  "/community",
  "/u",
  "/p",
  "/rolls",
  "/templates",
];

/** Routes that are app sections whether or not anyone is signed in. */
export const PUBLIC_APP_PREFIXES = ["/lab", "/develop", "/shoot", "/looks", "/library", "/me", "/community", "/u", "/p", "/rolls", "/templates"];

function matches(path: string, prefix: string): boolean {
  if (prefix === "/") return path === "/";
  return path === prefix || path.startsWith(prefix + "/");
}

export function isAppRoute(path: string): boolean {
  return APP_ROUTE_PREFIXES.some((p) => matches(path, p));
}

export function isPublicAppRoute(path: string): boolean {
  return PUBLIC_APP_PREFIXES.some((p) => matches(path, p));
}

/**
 * Only same-origin, absolute paths are accepted as a post-auth destination.
 * Rejects protocol-relative ("//evil.com") and backslash tricks ("/\\evil.com").
 */
export function safeNext(raw: string | null | undefined): string | null {
  if (!raw) return null;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return null;
  if (/[\u0000-\u001f]/.test(raw)) return null;
  try {
    const u = new URL(raw, window.location.origin);
    if (u.origin !== window.location.origin) return null;
    return u.pathname + u.search + u.hash;
  } catch {
    return null;
  }
}

/** Short reason shown on the auth page when a protected section sent the user there. */
export function authReason(next: string | null): string | null {
  if (!next) return null;
  const path = next.split("?")[0];
  if (path.startsWith("/studio") || path.startsWith("/look-lab")) return "Sign in to use Look Lab. Free plan: 3 looks a month.";
  if (path.startsWith("/upgrade")) return "Sign in to choose a plan. You start on Free — no card needed.";
  if (path.startsWith("/settings")) return "Sign in to manage your account.";
  if (path.startsWith("/downloads") || path.startsWith("/purchase")) return "Sign in with the account you bought with to see your downloads.";
  if (path.startsWith("/beta")) return "Sign up or sign in to join the Kinora beta. Your invite is kept.";
  if (path.startsWith("/convert")) return "Sign in to convert LUTs between formats.";
  if (path.startsWith("/analyze")) return "Sign in to check a LUT for banding and clipping.";
  if (path.startsWith("/optimize")) return "Sign in to repair a LUT.";
  return "Sign in to continue.";
}
