import type { LucideIcon } from "lucide-react";
import {
  Aperture,
  Wand2,
  RefreshCw,
  BarChart3,
  Zap,
  Clapperboard,
  BookOpen,
  Crown,
  Home as HomeIcon,
} from "lucide-react";

/**
 * One vocabulary for every navigation surface (sidebar, marketing bar,
 * bottom tabs, footer). URL paths stay as they were; only the words changed.
 */
export interface NavEntry {
  href: string;
  label: string;
  hint: string;
  icon: LucideIcon;
  key: string;
}

export const NAV = {
  home: { key: "home", href: "/", label: "Home", hint: "Photos, looks & LUTs", icon: HomeIcon },
  create: { key: "create", href: "/studio", label: "Create LUT", hint: "From a photo, clip or before/after", icon: Wand2 },
  edit: { key: "edit", href: "/lab", label: "Edit", hint: "Apply looks to photos & video", icon: Aperture },
  convert: { key: "convert", href: "/convert", label: "Convert", hint: "Change a LUT's format", icon: RefreshCw },
  check: { key: "check", href: "/analyze", label: "Check LUT", hint: "Find banding & clipping", icon: BarChart3 },
  repair: { key: "repair", href: "/optimize", label: "Repair LUT", hint: "Smooth & fix bad points", icon: Zap },
  guides: { key: "guides", href: "/workflows", label: "Editor guides", hint: "Resolve, Premiere, CapCut…", icon: Clapperboard },
  learn: { key: "learn", href: "/learn", label: "Learn", hint: "How colour matching works", icon: BookOpen },
  plans: { key: "plans", href: "/upgrade", label: "Plans", hint: "Plans & limits", icon: Crown },
} satisfies Record<string, NavEntry>;

/** The single primary call to action, worded the same everywhere. */
export const CREATE_CTA = "Create a LUT";
