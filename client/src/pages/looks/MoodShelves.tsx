import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { ChevronRight } from "lucide-react";
import { MOODS, type Mood } from "@/lib/lab/moods";
import { LOOKS } from "@/lib/lab/pipeline";
import { builtinParams, lookKey } from "@/lib/lab/looklib";
import { useRender, useSample } from "@/pages/onboarding/samples";
import { useLookThumbs } from "@/pages/lab/develop/thumbs";
import { lookCode, lookTitle } from "@/pages/lab/develop/film";

/** True once the element has come near the screen; it stays true. */
function useNear<T extends Element>(margin = "400px") {
  const ref = useRef<T | null>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || near) return;
    if (typeof IntersectionObserver === "undefined") { setNear(true); return; }
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { setNear(true); io.disconnect(); } }, { rootMargin: margin });
    io.observe(el);
    return () => io.disconnect();
  }, [near, margin]);
  return [ref, near] as const;
}

const lookHref = (id: string) => `/look/${encodeURIComponent(lookKey.builtin(id))}`;

/** One mood: its looks side by side, each on the mood's own sample photo. */
function MoodShelf({ mood, hidden }: { mood: Mood; hidden: Set<string> }) {
  const [ref, near] = useNear<HTMLElement>();
  const px = useSample(near ? mood.sample : null, 280);
  const looks = useMemo(
    () => mood.looks.filter(id => !hidden.has(lookKey.builtin(id))).map(id => LOOKS.find(l => l.id === id)).filter((l): l is NonNullable<typeof l> => !!l),
    [mood, hidden],
  );
  const jobs = useMemo(() => looks.map(l => ({ key: l.id, params: builtinParams(l.id, {}), custom: null })), [looks]);
  const thumbs = useLookThumbs(px, jobs);
  if (!looks.length) return null;
  return (
    <section ref={ref} id={`mood-${mood.id}`} className="looks-mood" aria-labelledby={`mood-h-${mood.id}`} data-testid={`mood-${mood.id}`}>
      <header className="looks-mood-head">
        <h3 id={`mood-h-${mood.id}`}>{mood.name}</h3>
        <p>{mood.blurb}</p>
      </header>
      <div className="looks-mood-row">
        {looks.map(l => (
          <Link key={l.id} href={lookHref(l.id)} className="looks-mood-card" data-testid={`mood-look-${l.id}`}>
            <span className="looks-mood-img k-grain">
              {thumbs[l.id] ? <img src={thumbs[l.id]} alt="" draggable={false} /> : <span className="looks-card-wait" aria-hidden />}
            </span>
            <b title={l.name}><span className="lib-lcode">{lookCode(l.name)}</span> {lookTitle(l.name)}</b>
          </Link>
        ))}
      </div>
    </section>
  );
}

/** Kinora's looks grouped by what you're shooting. */
export function MoodShelves({ hidden }: { hidden: Set<string> }) {
  return (
    <div className="looks-moods" data-testid="looks-moods">
      <p className="looks-mood-note">Each mood is shown on a photo of that kind of scene. Tap a look to see it on your own photos.</p>
      {MOODS.map(m => <MoodShelf key={m.id} mood={m} hidden={hidden} />)}
    </div>
  );
}

/** One mood as a tile: its sample photo in the mood's first look. */
function MoodTile({ mood, near }: { mood: Mood; near: boolean }) {
  const px = useSample(near ? mood.sample : null, 320);
  const img = useRender(px, mood.looks[0]);
  return (
    <Link href={`/looks?mood=${mood.id}`} className="lib-mood dk-glass" data-testid={`library-mood-${mood.id}`}>
      <span className="lib-mood-img k-grain">{img ? <img src={img} alt="" draggable={false} /> : <span className="looks-card-wait" aria-hidden />}</span>
      <b>{mood.name}</b>
    </Link>
  );
}

/** A few moods to start from, for when nothing is saved yet. */
export function MoodTiles({ count = 6, title = "Start with a mood" }: { count?: number; title?: string }) {
  const [ref, near] = useNear<HTMLElement>("200px");
  return (
    <section ref={ref} className="lib-moods" aria-labelledby="lib-moods-h" data-testid="library-moods">
      <div className="lib-moods-head">
        <h3 id="lib-moods-h">{title}</h3>
        <Link href="/looks" className="lib-all">All moods <ChevronRight aria-hidden /></Link>
      </div>
      <div className="lib-moods-grid">
        {MOODS.slice(0, count).map(m => <MoodTile key={m.id} mood={m} near={near} />)}
      </div>
    </section>
  );
}

/** Every mood as a sideways row of tiles (Home). */
export function MoodRow() {
  const [ref, near] = useNear<HTMLDivElement>("200px");
  return (
    <div ref={ref} className="dh-moods" data-testid="mood-row">
      {MOODS.map(m => <MoodTile key={m.id} mood={m} near={near} />)}
    </div>
  );
}
