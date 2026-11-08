import type { LucideIcon } from "lucide-react";
import {
  Aperture,
  Camera,
  Wand2,
  RefreshCw,
  BarChart3,
  Zap,
  Clapperboard,
  BookOpen,
  Crown,
  Library,
  Home as HomeIcon,
  LifeBuoy,
} from "lucide-react";

/**
 * One vocabulary for every navigation surface (sidebar, marketing bar,
 * bottom tabs, footer). URL paths stay as they were (/lab, /studio), with
 * /develop, /shoot and /look-lab as shareable aliases.
 */
export interface NavEntry {
  href: string;
  label: string;
  hint: string;
  icon: LucideIcon;
  key: string;
}

export const NAV = {
  home: { key: "home", href: "/", label: "Home", hint: "Your photos, looks & exports", icon: HomeIcon },
  shoot: { key: "shoot", href: "/lab?camera=1", label: "Shoot", hint: "Camera with film looks live", icon: Camera },
  develop: { key: "develop", href: "/lab", label: "Develop", hint: "Film looks on photos & video", icon: Aperture },
  lookLab: { key: "looklab", href: "/studio", label: "Look Lab", hint: "Match a look from references", icon: Wand2 },
  convert: { key: "convert", href: "/convert", label: "Convert LUT", hint: "Change a LUT's file format", icon: RefreshCw },
  check: { key: "check", href: "/analyze", label: "Check LUT", hint: "Find banding & clipping", icon: BarChart3 },
  repair: { key: "repair", href: "/optimize", label: "Repair LUT", hint: "Smooth & fix bad points", icon: Zap },
  looks: { key: "looks", href: "/looks", label: "Looks", hint: "Your saved looks · export · LUT tools", icon: Library },
  guides: { key: "guides", href: "/guides", label: "Guides", hint: "Editor guides & how Kinora works", icon: Clapperboard },
  learn: { key: "learn", href: "/guides?tab=learn", label: "How Kinora works", hint: "The colour science, in plain words", icon: BookOpen },
  plans: { key: "plans", href: "/upgrade", label: "Plans", hint: "Plans & limits", icon: Crown },
  help: { key: "help", href: "/help", label: "Help", hint: "Answers & contact", icon: LifeBuoy },
} satisfies Record<string, NavEntry>;

/**
 * Kinora's four places, in the order people work: shoot, develop through a
 * look, match new looks in Look Lab. "LUT" only appears where files leave
 * Kinora (exports and the LUT tools).
 */
/** The single primary call to action, worded the same everywhere. */
export const CREATE_CTA = "Match a look";
