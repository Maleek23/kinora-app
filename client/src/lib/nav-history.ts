/**
 * Knows whether the previous history entry belongs to this app, so back
 * buttons can step back (like the phone's back gesture) when that stays in
 * Kinora, and go to a sensible parent page when the user arrived from outside.
 *
 * Every pushState gets an increasing index in history.state; replaceState
 * keeps it. Index 0 is the entry the user landed on.
 */
const KEY = "kinoraIdx";
type State = Record<string, unknown> | null;

let installed = false;
export function installNavHistory() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  const h = window.history;
  const idx = () => Number((h.state as State)?.[KEY] ?? 0);
  const push = h.pushState.bind(h), replace = h.replaceState.bind(h);
  const withIdx = (state: unknown, n: number) =>
    ({ ...(state && typeof state === "object" ? state : {}), [KEY]: n });
  h.pushState = (state, title, url) => push(withIdx(state, idx() + 1), title, url);
  h.replaceState = (state, title, url) => replace(withIdx(state, idx()), title, url);
  if ((h.state as State)?.[KEY] === undefined) replace(withIdx(h.state, 0), "");
}

/** True when going back stays inside Kinora. */
export function canGoBack(): boolean {
  return Number((window.history.state as State)?.[KEY] ?? 0) > 0;
}

/** Step back in history if that stays in the app, else go to `fallback`. */
export function goBack(navigate: (to: string, o?: { replace?: boolean }) => void, fallback = "/") {
  if (canGoBack()) window.history.back();
  else navigate(fallback, { replace: true });
}
