import { useEffect, useState } from "react";
import { Link } from "wouter";
import {
  BookOpen, Camera, Clapperboard, Crown, Download, FileText, FlaskConical, HelpCircle, Info, LogIn, LogOut,
  Lightbulb, RotateCcw, Settings, Shield, Sparkles, Users, PencilLine, UserRound,
} from "lucide-react";
import { community } from "@/lib/community";
import { useAuth } from "@/hooks/use-auth";
import { ManageBilling } from "@/components/shared/ManageBilling";
import { gallery, labRolls, library, useLibraryRevision } from "@/lib/lab/gallery";
import { useLookPrefs } from "@/lib/lab/looklib";
import { LOOKS } from "@/lib/lab/pipeline";
import { readFirstRun } from "@/lib/firstrun";
import { lookTitle } from "@/pages/lab/develop/film";
import { SAMPLES, VIBE, useRender, useSample } from "@/pages/onboarding/samples";
import { hideWebPurchases } from "@/lib/native/platform";
import { TIER_CONFIG, formatUsd, normalizeTier } from "@shared/tiers";
import { Group, codeFor } from "./LibraryHub";
import { FLAGS, setFlag, useFlag, type Flag } from "@/lib/flags";
import { haptic } from "@/lib/motion";
import { SettingsGroup } from "@/components/settings/SettingsGroup";

const FRAMES = 36;

interface Mine { photos: number; rolls: number; looks: number; recent: { id: string; url: string; code: string | null }[] }

/** Counts and the latest frames, all from this device. Object URLs are revoked on unmount. */
function useMine(): Mine | null {
  const [mine, setMine] = useState<Mine | null>(null);
  const rev = useLibraryRevision();
  useEffect(() => {
    let alive = true; const urls: string[] = [];
    Promise.all([gallery.list(), library.list(), labRolls.list().catch(() => [])]).then(([items, looks, lab]) => {
      if (!alive) return;
      const imgs = items.filter((i) => i.blob.type.startsWith("image/")).sort((a, b) => b.created - a.created);
      const rollIds = new Set(items.map((i) => i.rollId).filter(Boolean));
      const recent = imgs.slice(0, 9).map((i) => { const url = URL.createObjectURL(i.blob); urls.push(url); return { id: i.id, url, code: codeFor(i) }; });
      setMine({ photos: imgs.length, rolls: new Set([...rollIds, ...lab.map((r) => r.id)]).size, looks: looks.length, recent });
    }).catch(() => alive && setMine({ photos: 0, rolls: 0, looks: 0, recent: [] }));
    return () => { alive = false; urls.forEach((u) => URL.revokeObjectURL(u)); };
  }, [rev]);
  return mine;
}

/**
 * Me (tab, L1), from the prototype's own profile: who you are and your plan,
 * how Kinora looks, what you've made on this device, then settings, help and
 * legal. The long, rarely used lists (help, labs, legal) fold to one row each.
 */
export default function MeHub() {
  const { user, logoutMutation } = useAuth();
  const tier = normalizeTier(user?.tier);
  const plan = TIER_CONFIG[tier];
  const mine = useMine();
  const favs = useLookPrefs().favs.length;
  const isAdmin = !!(user as { isAdmin?: boolean } | null)?.isAdmin;
  const sells = !hideWebPurchases();

  // Community profile: handle, display name and photo (email and phone stay private)
  const [prof, setProf] = useState<{ handle: string | null; displayName: string | null; avatarUrl: string | null } | null>(null);
  useEffect(() => {
    if (!user) { setProf(null); return; }
    community.me().then((m) => setProf({ handle: m.profile?.handle ?? null, displayName: m.profile?.displayName ?? null, avatarUrl: m.public.avatarUrl })).catch(() => setProf(null));
  }, [user]);
  const name = user ? (prof?.displayName || user.username?.trim() || user.email.split("@")[0]) : "You";
  const initial = (name[0] ?? "K").toUpperCase();
  const shot = mine?.photos ?? 0;
  const roll = Math.floor(shot / FRAMES) + 1, frame = shot % FRAMES;
  const pad = (n: number) => String(n).padStart(2, "0");

  // Style chips and the backdrop come from the looks you picked in "Pick your vibe".
  const [vibe] = useState(() => readFirstRun().vibe.filter((id) => LOOKS.some((l) => l.id === id)));
  const chips = vibe.slice(0, 3).map((id) => lookTitle(LOOKS.find((l) => l.id === id)!.name));
  const top = vibe[0] ?? "film-500t";
  const scene = VIBE.find(([, l]) => l === top)?.[0] ?? "tallinn";
  const backdrop = useRender(useSample(SAMPLES[scene].src, 360), top);

  return (
    <div className="dk-hub me" data-testid="me-hub">
      <div className="me-bd" aria-hidden="true">{backdrop && <img src={backdrop} alt="" />}</div>
      <div className="me-top">
        <span className="me-lcd" aria-label={`${shot} photos: roll ${roll}, frame ${frame} of ${FRAMES}`}>
          <i>ROLL</i><b>{pad(roll)}</b><i>·</i><b>{pad(frame)}</b><i>/{FRAMES}</i>
        </span>
        {user && <Link href="/settings" className="dk-ibtn dk-glass" aria-label="Settings" data-testid="me-settings"><Settings aria-hidden /></Link>}
      </div>

      <section className="me-id" aria-label="Profile">
        {prof?.avatarUrl ? <img className="me-av" src={prof.avatarUrl} alt="" /> : <span className="me-av" aria-hidden="true">{initial}</span>}
        <h1 className="dk-serif me-name" title={user?.email}>{name}</h1>
        <p className="me-handle">
          {user ? <>{prof?.handle ? `@${prof.handle}` : user.email} · <b>{plan.displayName}</b></> : "Not signed in · Shoot and Develop work without an account"}
        </p>
        {user && (
          <div className="me-cta">
            <Link href="/me/profile" className="me-ghost dk-glass" data-testid="me-edit-profile"><PencilLine className="h-4 w-4" aria-hidden /> {prof?.handle ? "Edit profile" : "Set up your profile"}</Link>
            {prof?.handle && <Link href={`/u/${prof.handle}`} className="me-ghost dk-glass" data-testid="me-view-profile"><UserRound className="h-4 w-4" aria-hidden /> View profile</Link>}
          </div>
        )}
        {chips.length > 0 && (
          <ul className="me-chips" aria-label="Your style">{chips.map((c) => <li key={c} className="dk-glass">{c}</li>)}</ul>
        )}
        {!user && (
          <div className="me-cta">
            <Link href="/auth?mode=login" className="dk-btn-amber" data-testid="me-login"><LogIn className="h-4 w-4" aria-hidden /> Log in</Link>
            <Link href="/auth" className="me-ghost dk-glass">Create account</Link>
          </div>
        )}
      </section>

      <div className="me-stats" role="list" aria-label="On this device">
        {([[mine?.photos, "Photos"], [mine?.rolls, "Rolls"], [mine?.looks, "My looks"], [favs, "Saved"]] as [number | undefined, string][]).map(([n, l]) => (
          <div key={l} role="listitem" className="me-stat dk-glass"><b>{n ?? "–"}</b><span>{l}</span></div>
        ))}
      </div>

      {tier === "free" ? (
        sells && (
          <Link href="/upgrade?from=me" className="me-plan dk-glass is-up" data-testid="me-plan" data-web-purchase>
            <span className="me-plan-ic"><Crown aria-hidden /></span>
            <span className="min-w-0">
              <b>Kinora <em className="dk-serif">Plus</em></b>
              <small>As many LUTs and Look Lab looks as you like. {formatUsd(TIER_CONFIG.plus.priceMonthly)} a month or {formatUsd(TIER_CONFIG.plus.priceYearly)} a year.</small>
            </span>
            <span className="me-plan-go">See plans</span>
          </Link>
        )
      ) : (
        <div className="me-plan dk-glass" data-testid="me-plan">
          <span className="me-plan-ic"><Sparkles aria-hidden /></span>
          <span className="min-w-0">
            <b>Kinora <em className="dk-serif">{plan.displayName}</em></b>
            <small>{plan.tagline}. Your plan.</small>
          </span>
          {sells && <ManageBilling className="me-plan-go" label="Manage" />}
        </div>
      )}

      {mine && mine.recent.length > 0 && (
        <section aria-labelledby="me-frames">
          <div className="dk-section-h"><h2 id="me-frames" className="dk-eyebrow-c">Latest frames</h2><Link href="/library" className="me-link">All photos</Link></div>
          <div className="me-grid">
            {mine.recent.map((r) => (
              <Link key={r.id} href={`/lab?photo=${encodeURIComponent(r.id)}`} aria-label={`Open in Develop${r.code ? `, ${r.code}` : ""}`}>
                <img src={r.url} alt="" loading="lazy" />
                {r.code && <span className="dk-code">{r.code}</span>}
              </Link>
            ))}
          </div>
          <p className="dk-fine me-c">Photos stay on this device.</p>
        </section>
      )}

      <Group id="me-community" title="Community" rows={[
        { href: "/community", icon: Users, title: "Community", sub: "Edits people shared, with their looks" },
        ...(prof?.handle ? [{ href: `/u/${prof.handle}`, icon: UserRound, title: "Your posts", sub: `@${prof.handle}` }] : []),
      ]} />

      <Group id="me-account" title="Account" rows={[
        ...(sells ? [{ href: "/upgrade?from=me", icon: Crown, title: "Plan", sub: `${plan.displayName} · ${tier === "free" ? "see Plus and Pro" : "compare plans"}` }] : []),
        ...(user ? [{ href: "/settings", icon: Settings, title: "Settings", sub: "Account, profile, privacy and delete account" }] : []),
        { href: "/downloads", icon: Download, title: "Purchases & downloads", sub: "Packs you own" },
        { href: "/start?s=personal&from=me", icon: Camera, title: "Camera and editor", sub: "What you shoot with and edit in, so LUTs export for it" },
      ]} />

      <Group id="me-help" title="Help & guides" fold="Editor guides, installing LUTs, how Kinora works" rows={[
        { href: "/help", icon: HelpCircle, title: "Help", sub: "Answers and contact" },
        { href: "/guides", icon: Clapperboard, title: "Editor guides", sub: "Resolve, Premiere, Final Cut, CapCut and more" },
        { href: "/resources/install-luts", icon: Download, title: "Install LUTs", sub: "Where each editor keeps them" },
        { href: "/guides?tab=learn", icon: BookOpen, title: "How Kinora works", sub: "The colour science, in plain words" },
        { href: "/technical", icon: FlaskConical, title: "Technical notes", sub: "Measurements and validation" },
        { href: "/?tour=1", icon: Lightbulb, title: "Replay tips", sub: "Show the Home tour again" },
        { href: "/start", icon: RotateCcw, title: "Restart onboarding", sub: "See the welcome flow and pick your vibe again" },
      ]} />

      <SettingsGroup id="me-labs" title="Labs" hint="Features still in the darkroom, on this device">
        <div className="dk-list sg-list me-labs">
          {FLAGS.map((f) => <LabRow key={f.id} id={f.id} name={f.name} note={f.note} />)}
        </div>
      </SettingsGroup>

      <Group id="me-about" title="About & legal" fold="Privacy, terms, refunds" rows={[
        { href: "/about", icon: Info, title: "About Kinora", sub: "Who makes it and why" },
        { href: "/privacy", icon: Shield, title: "Privacy", sub: "Your photos stay on your device" },
        { href: "/terms", icon: FileText, title: "Terms", sub: "Plans, packs and payment" },
        { href: "/refunds", icon: FileText, title: "Refunds", sub: "How to ask for one" },
        ...(isAdmin ? [{ href: "/admin", icon: Settings, title: "Admin", sub: "Staff only" }] : []),
      ]} />

      {user && (
        <button type="button" className="dk-row dk-glass me-out" onClick={() => logoutMutation.mutate()} data-testid="me-logout">
          <span className="dk-ic-sq"><LogOut /></span>
          <span><b>Log out</b></span>
        </button>
      )}
    </div>
  );
}

function LabRow({ id, name, note }: { id: Flag; name: string; note: string }) {
  const on = useFlag(id);
  return (
    <div className="dk-row sk-sw-row">
      <span><b id={`lab-${id}`}>{name}</b><small>{note}</small></span>
      <button type="button" role="switch" aria-checked={on} aria-labelledby={`lab-${id}`} className="sk-switch" onClick={() => { setFlag(id, !on); haptic("select"); }} data-testid={`flag-${id}`} />
    </div>
  );
}
