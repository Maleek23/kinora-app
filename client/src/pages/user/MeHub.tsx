import { Link } from "wouter";
import { BookOpen, Crown, FileText, HelpCircle, Info, LogIn, LogOut, Settings, Shield, Clapperboard, Download, FlaskConical, RotateCcw } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useTheme, type ThemeMode } from "@/components/layout/ThemeProvider";
import { TIER_CONFIG, normalizeTier } from "@shared/tiers";
import { Group } from "./LibraryHub";

const MODES: { id: ThemeMode; label: string }[] = [
  { id: "system", label: "System" },
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
];

/**
 * Me (tab): profile, plan, appearance, settings, help and guides, about and
 * legal. Everything the old You sheet and sidebar footer held lives here.
 */
export default function MeHub() {
  const { user, logoutMutation } = useAuth();
  const { mode, setMode } = useTheme();
  const tier = normalizeTier(user?.tier);
  const initial = (user?.email?.[0] ?? "K").toUpperCase();
  const isAdmin = !!(user as { isAdmin?: boolean } | null)?.isAdmin;

  return (
    <div className="dk-hub" data-testid="me-hub">
      <section className="dk-profile dk-glass" aria-label="Profile">
        <span className="dk-avatar" aria-hidden="true">{initial}</span>
        <span className="min-w-0 flex-1">
          {user ? (
            <>
              <b className="block truncate text-[15px]" title={user.email}>{user.email}</b>
              <span className="dk-fine">{TIER_CONFIG[tier].displayName} plan</span>
            </>
          ) : (
            <>
              <b className="block text-[15px]">Not signed in</b>
              <span className="dk-fine">Shoot and Develop work without an account.</span>
            </>
          )}
        </span>
        {!user && (
          <Link href="/auth" className="dk-btn-amber" data-testid="me-login"><LogIn className="h-4 w-4" aria-hidden /> Log in</Link>
        )}
      </section>

      <section aria-labelledby="me-style">
        <div className="dk-section-h"><h2 id="me-style" className="dk-eyebrow-c">Appearance</h2></div>
        <div className="dk-seg dk-glass" role="group" aria-label="Appearance">
          {MODES.map((m) => (
            <button key={m.id} type="button" aria-pressed={mode === m.id} onClick={() => setMode(m.id)} data-testid={`me-theme-${m.id}`}>
              {m.label}
            </button>
          ))}
        </div>
      </section>

      <Group id="me-account" title="Account" rows={[
        { href: "/upgrade", icon: Crown, title: "Plan", sub: user ? `${TIER_CONFIG[tier].displayName} · see Plus and Pro` : "Free · see Plus and Pro" },
        ...(user ? [{ href: "/settings", icon: Settings, title: "Settings", sub: "Account, profile, privacy and delete account" }] : []),
        { href: "/downloads", icon: Download, title: "Purchases & downloads", sub: "Packs you own" },
      ]} />

      <Group id="me-help" title="Help & guides" rows={[
        { href: "/help", icon: HelpCircle, title: "Help", sub: "Answers and contact" },
        { href: "/guides", icon: Clapperboard, title: "Editor guides", sub: "Resolve, Premiere, Final Cut, CapCut and more" },
        { href: "/resources/install-luts", icon: Download, title: "Install LUTs", sub: "Where each editor keeps them" },
        { href: "/guides?tab=learn", icon: BookOpen, title: "How Kinora works", sub: "The colour science, in plain words" },
        { href: "/technical", icon: FlaskConical, title: "Technical notes", sub: "Measurements and validation" },
        { href: "/start", icon: RotateCcw, title: "Restart onboarding", sub: "See the welcome flow and pick your vibe again" },
      ]} />

      <Group id="me-about" title="About & legal" rows={[
        { href: "/about", icon: Info, title: "About Kinora", sub: "Who makes it and why" },
        { href: "/privacy", icon: Shield, title: "Privacy", sub: "Your photos stay on your device" },
        { href: "/terms", icon: FileText, title: "Terms", sub: "Plans, packs and payment" },
        { href: "/refunds", icon: FileText, title: "Refunds", sub: "How to ask for one" },
        ...(isAdmin ? [{ href: "/admin", icon: Settings, title: "Admin", sub: "Staff only" }] : []),
      ]} />

      {user && (
        <button
          type="button"
          className="dk-row dk-glass"
          style={{ borderRadius: 20 }}
          onClick={() => logoutMutation.mutate()}
          data-testid="me-logout"
        >
          <span className="dk-ic-sq"><LogOut /></span>
          <span><b>Log out</b></span>
        </button>
      )}
    </div>
  );
}
