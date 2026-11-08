import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, BookOpen, Music } from "lucide-react";
import { bakeHeadLut, bakeLut, needsHeadLut, type LabParams } from "@/lib/lab/pipeline";
import type { GalleryItem } from "@/lib/lab/gallery";
import { textureState } from "@/lib/lab/texture";
import { makeReel, type ReelTextStyle } from "@/lib/lab/reel";
import { download } from "@/lib/lab/looklib";
import { dayKey, dayLabel } from "@/lib/lab/shoot";
import { TextOptions } from "./ReelOptions";

type Range = "week" | "month" | "all" | "custom";

/**
 * The clip diary: one short clip a day. Pick a stretch of days and make a film
 * of them in date order, each clip stamped with its day.
 */
export function DiaryView({ items, onBack, onSave }: {
  items: GalleryItem[]; onBack: () => void; onSave: (blob: Blob, params: LabParams, name: string) => void;
}) {
  // the latest clip of each day
  const days = useMemo(() => {
    const m = new Map<string, GalleryItem>();
    for (const i of items) if (i.diaryDate) { const p = m.get(i.diaryDate); if (!p || p.created < i.created) m.set(i.diaryDate, i); }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [items]);
  const today = dayKey(new Date());
  const [range, setRange] = useState<Range>("week");
  const [from, setFrom] = useState(() => days[0]?.[0] ?? today);
  const [to, setTo] = useState(today);
  const [montage, setMontage] = useState(true);
  const [dates, setDates] = useState(true);
  const [title, setTitle] = useState("");
  const [style, setStyle] = useState<ReelTextStyle>("grotesk");
  const [shadow, setShadow] = useState(true);
  const [music, setMusic] = useState<File | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [film, setFilm] = useState<{ url: string; blob: Blob; ext: string; duration: number } | null>(null);
  useEffect(() => () => { if (film) URL.revokeObjectURL(film.url); }, [film]);

  const chosen = useMemo(() => {
    const back = (n: number) => { const d = new Date(); d.setDate(d.getDate() - (n - 1)); return dayKey(d); };
    const [a, b] = range === "week" ? [back(7), today] : range === "month" ? [back(30), today] : range === "all" ? ["0000", "9999"] : [from <= to ? from : to, from <= to ? to : from];
    return days.filter(([d]) => d >= a && d <= b);
  }, [days, range, from, to, today]);

  const make = async () => {
    if (!chosen.length || busy) return;
    setMsg(null); setFilm(null);
    const params = chosen[chosen.length - 1][1].params;
    try {
      setBusy("Making film… 0%");
      const r = await makeReel({
        clips: chosen.map(([, i]) => i.blob), aspect: "9:16", crossfade: 6, montage, music,
        texts: chosen.map(([d]) => ({ date: dates ? dayLabel(d) : undefined })), title: title.trim() || undefined, textStyle: style, textShadow: shadow,
        lut: bakeLut(params, null, 33), lutSize: 33, headLut: needsHeadLut(params) ? bakeHeadLut(params, null, 33) : null,
        state: { ...textureState(params, { video: true }), seed: 1 },
        onProgress: f => setBusy(`Making film… ${Math.round(f * 100)}%`),
      });
      const name = `Diary film · ${dayLabel(chosen[0][0])} – ${dayLabel(chosen[chosen.length - 1][0])}`;
      // the film is graded already, so it's stored with a neutral look
      onSave(r.blob, { ...params, look: "neutral" }, name);
      setFilm({ url: URL.createObjectURL(r.blob), blob: r.blob, ext: r.ext, duration: r.duration });
      if (r.notice) setMsg(r.notice);
    } catch (e) { setMsg((e as Error).message || "The film couldn't be made."); }
    finally { setBusy(null); }
  };

  const share = async () => {
    if (!film) return;
    const file = new File([film.blob], `kinora_diary.${film.ext}`, { type: film.blob.type });
    if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title: "Kinora diary" }); return; } catch { /* fall back */ } }
    download(film.blob, file.name);
  };

  const chip = (on: boolean) => `min-h-[44px] rounded-full px-3.5 text-sm ${on ? "bg-white text-black" : "hover:bg-white/10"}`;
  return (
    <div className="darkroom flex min-h-screen flex-col bg-[#0f0f10] text-[#ededee]" style={{ colorScheme: "dark" }}>
      <header className="flex items-center gap-2 border-b border-white/10 px-[max(16px,env(safe-area-inset-left))] py-3 pt-[max(12px,env(safe-area-inset-top))]">
        <button type="button" onClick={onBack} aria-label="Back to Develop" className="-ml-2 flex h-11 w-11 items-center justify-center rounded-full hover:bg-white/10"><ArrowLeft className="h-5 w-5" /></button>
        <BookOpen className="h-4 w-4 text-white/70" />
        <h1 className="text-sm font-medium" data-testid="diary-title">Clip diary</h1>
        <span className="ml-auto font-mono text-xs text-white/60">{days.length} day{days.length === 1 ? "" : "s"}</span>
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 px-[max(16px,env(safe-area-inset-left))] pb-[max(24px,env(safe-area-inset-bottom))] pt-4">
        {days.length === 0 && <p className="py-12 text-center text-sm text-white/60">No diary clips yet. In Shoot, choose Reel and turn on Diary to keep one clip a day.</p>}
        {days.length > 0 && <>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-full bg-white/10 p-1" role="radiogroup" aria-label="Days to include">
              {([["week", "Last 7 days"], ["month", "Last 30 days"], ["all", "All"], ["custom", "Custom"]] as const).map(([v, l]) => (
                <button key={v} type="button" role="radio" aria-checked={range === v} onClick={() => setRange(v)} className={chip(range === v)} data-testid={`diary-range-${v}`}>{l}</button>
              ))}
            </div>
            {range === "custom" && (
              <span className="flex items-center gap-2 text-sm">
                <label className="flex items-center gap-1">From <input type="date" value={from} onChange={e => setFrom(e.target.value)} className="min-h-[44px] rounded-md bg-white/10 px-2" /></label>
                <label className="flex items-center gap-1">to <input type="date" value={to} onChange={e => setTo(e.target.value)} className="min-h-[44px] rounded-md bg-white/10 px-2" /></label>
              </span>
            )}
          </div>

          <ol className="grid grid-cols-4 gap-2 sm:grid-cols-7" aria-label="Days in the film" data-testid="diary-days">
            {days.map(([d]) => {
              const on = chosen.some(([c]) => c === d);
              return <li key={d} className={`flex min-h-[56px] flex-col items-center justify-center rounded-[10px] border text-center text-xs ${on ? "border-amber-300/70 bg-amber-300/10" : "border-white/10 text-white/45"}`} data-on={on}>
                <span className="font-mono">{dayLabel(d)}</span>
              </li>;
            })}
          </ol>

          <div className="flex flex-col gap-3 rounded-[16px] bg-white/[0.04] p-3">
            <TextOptions montage={montage} setMontage={setMontage} dates={dates} setDates={setDates} title={title} setTitle={setTitle} style={style} setStyle={setStyle} shadow={shadow} setShadow={setShadow} />
            <label className="flex min-h-[44px] w-fit cursor-pointer items-center gap-1.5 rounded-full border border-white/30 px-3 text-sm">
              <Music className="h-4 w-4" />{music ? music.name.slice(0, 24) : "Add your audio"}
              <input type="file" accept="audio/*" className="sr-only" onChange={e => setMusic(e.target.files?.[0] ?? null)} />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={make} disabled={!chosen.length || !!busy} data-testid="diary-make"
              className="min-h-[44px] rounded-full bg-white px-5 text-sm font-medium text-black disabled:opacity-40">Make film · {chosen.length} day{chosen.length === 1 ? "" : "s"}</button>
            {busy && <span className="text-sm text-white/70" role="status">{busy}</span>}
            {msg && <span className="text-sm text-amber-200" role="alert">{msg}</span>}
          </div>

          {film && (
            <div className="flex flex-col items-start gap-2" data-testid="diary-film">
              <video src={film.url} controls playsInline className="max-h-[60vh] rounded-[12px] bg-black" />
              <div className="flex items-center gap-2">
                <span className="text-sm">Film ready · {Math.round(film.duration)} s · saved to Develop</span>
                <button type="button" onClick={share} className="min-h-[44px] rounded-full border border-white/30 px-4 text-sm" data-testid="diary-download">Download</button>
              </div>
            </div>
          )}
        </>}
      </main>
    </div>
  );
}
