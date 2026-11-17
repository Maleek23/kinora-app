import { createContext, useContext, useEffect, useState } from "react";
import { setStatusBarTheme } from "@/lib/native/statusbar";

type Theme = "light" | "dark";
/** What the person chose: follow the device, pin light or dark, or OLED (dark on true black). */
export type ThemeMode = "system" | Theme | "oled";
/** The three Darkroom skins (docs/design/prototype: Themes & play). */
export type Skin = "safelight" | "red" | "contact";
/** Accessibility switches, on top of whatever the device asks for. */
export interface A11yPrefs { contrast: boolean; transparency: boolean; largeText: boolean; reduceMotion: boolean }

export const SKINS: { id: Skin; name: string; short: string; note: string }[] = [
  { id: "safelight", name: "Safelight", short: "Safelight", note: "Amber instrument, frosted glass" },
  { id: "red", name: "Darkroom Red", short: "Red", note: "Night mode for your eyes" },
  { id: "contact", name: "Contact Sheet", short: "Contact", note: "Paper, ink, grease pencil" },
];
export const MODES: { id: ThemeMode; label: string }[] = [
  { id: "system", label: "System" },
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
  { id: "oled", label: "OLED" },
];

interface ThemeContextType {
  /** The theme in effect right now. */
  theme: Theme;
  mode: ThemeMode;
  setMode: (m: ThemeMode) => void;
  toggleTheme: () => void;
  skin: Skin;
  setSkin: (s: Skin) => void;
  a11y: A11yPrefs;
  setA11y: (k: keyof A11yPrefs, on: boolean) => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

// v2: the old app saved "light" for everyone, so a fresh key lets everyone start on System.
// index.html reads both keys before first paint, so keep the names and shapes in step with it.
const KEY = "kinora.theme.v2";
const LOOK_KEY = "kinora.look.v1";
const NO_A11Y: A11yPrefs = { contrast: false, transparency: false, largeText: false, reduceMotion: false };
const darkQuery = () => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null);

/** Browser chrome colour per skin and side (the skin's app background). */
const CHROME: Record<Skin, Record<Theme, string>> = {
  safelight: { light: "#EAE3DC", dark: "#13100E" },
  red: { light: "#F2DDD2", dark: "#0B0202" },
  contact: { light: "#F4F3EF", dark: "#0E0E0D" },
};

function readMode(): ThemeMode {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" || v === "oled" ? v : "system";
  } catch {
    return "system";
  }
}

function readLook(): { skin: Skin; a11y: A11yPrefs } {
  try {
    const v = JSON.parse(localStorage.getItem(LOOK_KEY) || "{}");
    const skin: Skin = SKINS.some((s) => s.id === v.skin) ? v.skin : "safelight";
    const a11y = { ...NO_A11Y };
    for (const k of Object.keys(NO_A11Y) as (keyof A11yPrefs)[]) a11y[k] = v[k] === true;
    return { skin, a11y };
  } catch {
    return { skin: "safelight", a11y: { ...NO_A11Y } };
  }
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>(readMode);
  const [look, setLook] = useState(readLook);
  const [systemDark, setSystemDark] = useState<boolean>(() => !!darkQuery()?.matches);

  useEffect(() => {
    const q = darkQuery();
    if (!q) return;
    const on = () => setSystemDark(q.matches);
    q.addEventListener?.("change", on);
    return () => q.removeEventListener?.("change", on);
  }, []);

  const theme: Theme = mode === "system" ? (systemDark ? "dark" : "light") : mode === "oled" ? "dark" : mode;

  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove("light", "dark");
    root.classList.add(theme);
    if (mode === "oled") root.dataset.oled = "1"; else delete root.dataset.oled;
    setStatusBarTheme(theme === "dark");
    try {
      if (mode === "system") localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, mode);
    } catch { /* storage blocked */ }
  }, [theme, mode]);

  useEffect(() => {
    const root = document.documentElement;
    if (look.skin === "safelight") delete root.dataset.skin; else root.dataset.skin = look.skin;
    const flag = (k: string, v: string, on: boolean) => { if (on) root.dataset[k] = v; else delete root.dataset[k]; };
    flag("contrast", "high", look.a11y.contrast);
    flag("transparency", "reduce", look.a11y.transparency);
    flag("text", "large", look.a11y.largeText);
    flag("motion", "reduce", look.a11y.reduceMotion);
    try { localStorage.setItem(LOOK_KEY, JSON.stringify({ skin: look.skin, ...look.a11y })); } catch { /* storage blocked */ }
  }, [look]);

  // Keep the browser's own chrome (mobile address bar, form controls) in step with the app.
  useEffect(() => {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", mode === "oled" ? "#000000" : CHROME[look.skin][theme]);
  }, [theme, mode, look.skin]);

  const setMode = (m: ThemeMode) => setModeState(m);
  const toggleTheme = () => setModeState(theme === "light" ? "dark" : "light");
  const setSkin = (skin: Skin) => setLook((l) => ({ ...l, skin }));
  const setA11y = (k: keyof A11yPrefs, on: boolean) => setLook((l) => ({ ...l, a11y: { ...l.a11y, [k]: on } }));

  return (
    <ThemeContext.Provider value={{ theme, mode, setMode, toggleTheme, skin: look.skin, setSkin, a11y: look.a11y, setA11y }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error("useTheme must be used within ThemeProvider");
  }
  return context;
}
