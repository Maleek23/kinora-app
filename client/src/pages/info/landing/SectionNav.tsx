import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "./motion";

/**
 * Sticky chapter bar under the site nav: where you are on the page, how far
 * through it you are, and a jump to any chapter. Appears once the hero is
 * scrolled past.
 */
export function SectionNav({ items, after }: { items: { id: string; label: string }[]; after: string }) {
  const [active, setActive] = useState(items[0].id);
  const [shown, setShown] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const reduce = useReducedMotion();

  useEffect(() => {
    const hero = document.getElementById(after);
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const doc = document.documentElement;
        const p = Math.min(1, Math.max(0, window.scrollY / Math.max(1, doc.scrollHeight - window.innerHeight)));
        bar.current?.style.setProperty("--p", String(p));
        setShown(!!hero && hero.getBoundingClientRect().bottom < 80);
        // the chapter whose top is nearest above the reading line
        const line = window.innerHeight * 0.35;
        let cur = items[0].id;
        for (const it of items) { const el = document.getElementById(it.id); if (el && el.getBoundingClientRect().top <= line) cur = it.id; }
        setActive(cur);
      });
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => { window.removeEventListener("scroll", onScroll); window.removeEventListener("resize", onScroll); cancelAnimationFrame(raf); };
  }, [items, after]);

  // Keep the active chip in view on phones (the list scrolls sideways)
  useEffect(() => {
    const el = list.current?.querySelector<HTMLElement>(`[data-id="${active}"]`);
    const ul = list.current;
    if (el && ul && ul.scrollWidth > ul.clientWidth) ul.scrollTo({ left: el.offsetLeft - 16, behavior: reduce ? "auto" : "smooth" });
  }, [active, reduce]);

  const jump = (e: React.MouseEvent, id: string) => {
    e.preventDefault();
    const el = document.getElementById(id);
    if (!el) return;
    const y = el.getBoundingClientRect().top + window.scrollY - 104;
    window.scrollTo({ top: y, behavior: reduce ? "auto" : "smooth" });
    (el.querySelector("h2") as HTMLElement | null)?.focus({ preventScroll: true });
  };

  return (
    <nav className={"kf-chapters" + (shown ? " is-shown" : "")} aria-label="On this page" ref={bar} data-testid="landing-chapters">
      <ol ref={list}>
        {items.map((it, k) => (
          <li key={it.id} data-id={it.id}>
            <a href={`#${it.id}`} onClick={e => jump(e, it.id)} aria-current={active === it.id ? "true" : undefined}>
              <span className="kf-mono" aria-hidden>{String(k + 1).padStart(2, "0")}</span>{it.label}
            </a>
          </li>
        ))}
      </ol>
      <span className="kf-progress" aria-hidden />
    </nav>
  );
}
