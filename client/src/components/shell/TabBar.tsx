import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { Camera, History, LayoutTemplate, Map, SlidersHorizontal, Users, Wand2 } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { gallery } from "@/lib/lab/gallery";
import { lastEdit, ago } from "@/lib/lab/recent";
import { KSheet } from "./KSheet";
import { IconCreate, IconHome, IconLibrary, IconLooks, IconMe } from "./icons";
import { TABS, tabFor, type TabKey } from "./tabs";
import { haptic } from "@/lib/motion";
import { useFlag } from "@/lib/flags";
import { useAuth } from "@/hooks/use-auth";

const ICONS: Record<TabKey, () => JSX.Element> = {
  home: IconHome,
  darkroom: IconLooks,
  create: IconCreate,
  library: IconLibrary,
  me: IconMe,
};

/** Hold Create this long to go straight to the camera. */
const HOLD_MS = 450;

/**
 * The tab bar: Home · Community · Create · Library · Me. A floating pill
 * on phones and tablets; a left rail from 1024px (darkroom.css). Create opens
 * the Create sheet; press and hold it to open the camera.
 */
export function TabBar() {
  const [location, navigate] = useLocation();
  const search = useSearch();
  const [createOpen, setCreateOpen] = useState(false);
  const [holding, setHolding] = useState(false);
  const timer = useRef<number | null>(null);
  const held = useRef(false);
  const current = tabFor(location, search);

  const clearHold = () => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
    setHolding(false);
  };
  useEffect(() => clearHold, []);

  const startHold = () => {
    held.current = false;
    setHolding(true);
    timer.current = window.setTimeout(() => {
      held.current = true;
      setHolding(false);
      haptic(12);
      navigate("/lab?camera=1");
    }, HOLD_MS);
  };

  return (
    <>
      <nav className="dk-tabbar dk-glass-hi" aria-label="Main" data-testid="tabbar">
        <span className="dk-rail-mark" aria-hidden="true">KINORA</span>
        {TABS.map((t) => {
          const Icon = ICONS[t.key];
          if (t.key === "create") {
            return (
              <button
                key={t.key}
                type="button"
                className="dk-tab dk-tab-create"
                data-holding={holding || undefined}
                aria-haspopup="dialog"
                aria-expanded={createOpen}
                aria-label="Create: edit a photo, shoot or make a look. Press and hold to open the camera."
                data-testid="tab-create"
                onPointerDown={startHold}
                onPointerUp={clearHold}
                onPointerLeave={clearHold}
                onPointerCancel={clearHold}
                onContextMenu={(e) => e.preventDefault()}
                onClick={() => {
                  if (held.current) { held.current = false; return; }
                  setCreateOpen(true);
                }}
              >
                <span className="dk-disc"><Icon /></span>
                <span>{t.label}</span>
              </button>
            );
          }
          const active = current === t.key;
          return (
            <Link
              key={t.key}
              href={t.href!}
              className="dk-tab"
              aria-current={active ? "page" : undefined}
              data-testid={`tab-${t.key}`}
            >
              <Icon />
              <span>{t.label}</span>
            </Link>
          );
        })}
      </nav>
      <CreateSheet open={createOpen} onOpenChange={setCreateOpen} />
    </>
  );
}

interface Tile {
  key: string;
  icon: LucideIcon;
  title: string;
  sub: string;
  href?: string;
  soon?: boolean;
}

/** "What are we making?": every way to start something, one tap from anywhere. */
export function CreateSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const [, navigate] = useLocation();
  const [cont, setCont] = useState<{ href: string; sub: string } | null>(null);
  const [located, setLocated] = useState(false);
  const { user } = useAuth();

  // "Continue editing" offers the last photo opened in Develop, if it is still on this device;
  // trips show once a photo on this device has a location.
  useEffect(() => {
    if (!open) return;
    const last = lastEdit.get();
    let alive = true;
    gallery.list()
      .then((list) => {
        if (!alive) return;
        setLocated(list.some((p) => p.info?.lat != null && p.info?.lng != null));
        const hit = last ? list.find((p) => p.id === last.id) : undefined;
        setCont(hit && last ? { href: `/lab?photo=${encodeURIComponent(hit.id)}`, sub: `${last.look || hit.name} · ${ago(last.at)}` } : null);
      })
      .catch(() => alive && setCont(null));
    return () => { alive = false; };
  }, [open]);

  const trips = useFlag("trips");
  // Only what someone can do right now: no empty "Continue editing", a note where an account is needed,
  // and trips once there is a photo with a place
  const needsAccount = user ? "" : " · free account";
  const tiles: Tile[] = [
    { key: "edit", icon: SlidersHorizontal, title: "Edit a photo", sub: "From your Library or files", href: "/lab" },
    { key: "shoot", icon: Camera, title: "Shoot", sub: "Camera with a look live", href: "/lab?camera=1" },
    { key: "template", icon: LayoutTemplate, title: "Use a template", sub: "A finished post with your photos", href: "/templates" },
    ...(cont ? [{ key: "continue", icon: History, title: "Continue editing", sub: cont.sub, href: cont.href }] : []),
    { key: "look", icon: Wand2, title: "Make a look", sub: `Look Lab, from a reference${needsAccount}`, href: "/studio" },
    { key: "roll", icon: Users, title: "Shared roll", sub: `Shoot together, develop overnight${needsAccount}`, href: "/rolls" },
    ...(trips && located ? [{ key: "trip", icon: Map, title: "Your trips", sub: "Days and places from your photos", href: "/library?s=trips" }] : []),
  ];

  return (
    <KSheet open={open} onOpenChange={onOpenChange} eyebrow="Create" title="What are we making?" testId="create-sheet">
      <div className="dk-ctiles">
        {tiles.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.key}
              type="button"
              className="dk-ctile dk-glass"
              aria-disabled={t.soon || undefined}
              data-testid={`create-${t.key}`}
              onClick={() => {
                if (t.soon || !t.href) return;
                onOpenChange(false);
                navigate(t.href);
              }}
            >
              <span className="dk-ctile-top">
                <span className="dk-ic-sq"><Icon /></span>
                {t.soon && <span className="dk-pill-soon">Coming soon</span>}
              </span>
              <b>{t.title}</b>
              <span>{t.sub}</span>
            </button>
          );
        })}
      </div>
      <p className="dk-fine">Tip: press and hold the Create button to go straight to the camera.</p>
    </KSheet>
  );
}

export default TabBar;
