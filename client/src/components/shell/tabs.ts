/**
 * The app's five tabs: Home · Looks · Create · Library · Me.
 *  Home: what to do next, templates, looks by mood, the community
 *  Looks: every look, Look Lab (make your own) and compare
 *  Create: a sheet of ways to start (edit, shoot, template, make a look, shared roll)
 *  Library: what's yours (photos, rolls, trips, exports and LUT tools)
 *  Me: profile, plan, settings, help
 * Every route belongs to one tab, so nothing is left without a home.
 */
export type TabKey = "home" | "looks" | "create" | "library" | "me";

export const TABS: { key: TabKey; label: string; href?: string }[] = [
  { key: "home", label: "Home", href: "/" },
  { key: "looks", label: "Looks", href: "/looks" },
  { key: "create", label: "Create" },
  { key: "library", label: "Library", href: "/library" },
  { key: "me", label: "Me", href: "/me" },
];

/** Route prefix → tab. First match wins; "/" only matches itself. */
export const ROUTE_TABS: [string, TabKey][] = [
  // Home: the community, profiles, posts, templates and Play
  ["/community", "home"],
  ["/u", "home"],
  ["/p", "home"],
  ["/play", "home"],
  ["/templates", "home"],
  // Looks: the catalogue, one look, Look Lab
  ["/looks", "looks"],
  ["/look", "looks"],
  ["/studio", "looks"],
  // Library: your photos (Develop's gallery), rolls, trips, exports and LUT tools
  ["/library", "library"],
  ["/lab", "library"],
  ["/rolls", "library"],
  ["/trip", "library"],
  ["/map", "library"],
  ["/convert", "library"],
  ["/analyze", "library"],
  ["/optimize", "library"],
  // Me: profile, plan, purchases, settings, help and guides, admin
  ["/me", "me"],
  ["/settings", "me"],
  ["/upgrade", "me"],
  ["/downloads", "me"],
  ["/purchase", "me"],
  ["/guides", "me"],
  ["/help", "me"],
  ["/resources", "me"],
  ["/admin", "me"],
  ["/", "home"],
];

function under(path: string, prefix: string) {
  if (prefix === "/") return path === "/";
  return path === prefix || path.startsWith(prefix + "/");
}

/** The tab that reads as current on `path` (null: none, e.g. the camera, which Create opens). */
export function tabFor(path: string, search = ""): TabKey | null {
  if (under(path, "/lab") && new URLSearchParams(search).get("camera") === "1") return null;
  for (const [prefix, tab] of ROUTE_TABS) if (under(path, prefix)) return tab;
  return null;
}
