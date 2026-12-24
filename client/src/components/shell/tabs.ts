/**
 * The Darkroom shell's five tabs, as in the prototype (docs/design/prototype):
 * Home · Community · Create · Library · Me. Community (key "darkroom") holds For you,
 * Following, Looks and Play, so the looks catalog sits under it too and which tab every existing route
 * belongs to, so nothing in today's app is left without a home
 * (docs/design/nav-map: "Nothing is lost").
 */
export type TabKey = "home" | "darkroom" | "create" | "library" | "me";

export const TABS: { key: TabKey; label: string; href?: string }[] = [
  { key: "home", label: "Home", href: "/" },
  { key: "darkroom", label: "Community", href: "/community" },
  { key: "create", label: "Create" },
  { key: "library", label: "Library", href: "/library" },
  { key: "me", label: "Me", href: "/me" },
];

/** Route prefix → tab. First match wins; "/" only matches itself. */
export const ROUTE_TABS: [string, TabKey][] = [
  // Darkroom: the community, profiles, posts, the looks catalog and Play
  ["/community", "darkroom"],
  ["/u", "darkroom"],
  ["/p", "darkroom"],
  ["/looks", "darkroom"],
  ["/templates", "darkroom"],
  ["/look", "darkroom"],
  ["/play", "darkroom"],
  // Library: your photos (Develop's gallery), your looks, Look Lab, exports and LUT tools
  ["/library", "library"],
  ["/lab", "library"],
  ["/studio", "library"],
  ["/downloads", "library"],
  ["/purchase", "library"],
  ["/convert", "library"],
  ["/analyze", "library"],
  ["/optimize", "library"],
  // Shared rolls: frames you shot with friends
  ["/rolls", "library"],
  // Me: profile, plan, settings, help and guides, admin
  ["/me", "me"],
  ["/settings", "me"],
  ["/upgrade", "me"],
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
