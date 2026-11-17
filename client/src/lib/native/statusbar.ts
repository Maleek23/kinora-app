import { useEffect } from "react";

/**
 * The iPhone status bar (clock, battery) in the app follows Kinora's own theme,
 * not the phone's: light text on dark screens, dark text on light ones. Pages
 * that are always dark (Develop, Look, Plans, Look Lab, the landing) hold it
 * light while they're open. No-op in browsers.
 */
type SB = typeof import("@capacitor/status-bar");
let sb: Promise<SB | null> | null = null;
const load = () => (sb ??= import("@capacitor/core")
  .then(({ Capacitor }) => (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable("StatusBar") ? import("@capacitor/status-bar") : null))
  .catch(() => null));

let themeDark = false, forced = 0;
function apply() {
  void load().then((m) => {
    if (!m) return;
    // Style.Dark = light text, for dark backgrounds
    m.StatusBar.setStyle({ style: forced > 0 || themeDark ? m.Style.Dark : m.Style.Light }).catch(() => undefined);
  });
}

/** ThemeProvider calls this whenever light/dark changes. */
export function setStatusBarTheme(dark: boolean) { themeDark = dark; apply(); }

/** For always-dark pages: light status-bar text while mounted. */
export function useDarkStatusBar(on = true) {
  useEffect(() => {
    if (!on) return;
    forced++; apply();
    return () => { forced--; apply(); };
  }, [on]);
}
