import { useEffect, useState } from "react";
import { Bell, BellRing, Clock } from "lucide-react";
import { LAB_TIMES, labCountdown, labReadyLabel, type LabRoll, type LabTime } from "@/lib/lab/shoot";
import { Bi, STRINGS, tr, type StringKey } from "@/lib/i18n/features";

const LABEL: Record<LabTime, StringKey> = { now: "labNow", "1h": "lab1h", overnight: "labOvernight" };

/** Roll setup: how long the finished roll spends at the lab (ラボ時間). */
export function LabTimePicker({ value, onChange }: { value: LabTime; onChange: (t: LabTime) => void }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
      <span className="shrink-0 text-[10.5px] leading-tight text-white/65"><Bi k="labTime" block className="text-[9px] text-white/45" /></span>
      <div className="flex rounded-full bg-white/10 p-0.5" role="radiogroup" aria-label={tr("labTime")} data-testid="roll-labtime">
        {LAB_TIMES.map(t => (
          <button key={t} type="button" role="radio" aria-checked={value === t} onClick={() => onChange(t)} data-testid={`roll-labtime-${t}`}
            className={`flex min-h-[32px] flex-col items-center justify-center rounded-full px-3 text-[12px] leading-none ${value === t ? "bg-white text-black" : "text-white/80"}`}><Bi k={LABEL[t]} block className="mt-0.5 text-[8.5px] opacity-65" /></button>
        ))}
      </div>
      </div>
      {value !== "now" && (
        <p className="text-[10.5px] leading-snug text-white/60" data-testid="roll-labtime-note">
          {STRINGS[value === "1h" ? "labNote1h" : "labNoteOvernight"].en} {STRINGS.labFree.en}
          <span lang="ja" className="block text-white/50">{STRINGS[value === "1h" ? "labNote1h" : "labNoteOvernight"].ja}{STRINGS.labFree.ja}</span>
        </p>
      )}
    </div>
  );
}

/** Ticks once a second while mounted (countdowns). */
export function useNow(every = 1000): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const id = window.setInterval(() => setNow(Date.now()), every); return () => clearInterval(id); }, [every]);
  return now;
}

type Perm = NotificationPermission | "unsupported";
const notifPerm = (): Perm => (typeof Notification === "undefined" ? "unsupported" : Notification.permission);

/**
 * A roll that isn't back from the lab yet: an undeveloped contact sheet
 * (blank negatives with edge numbers), the countdown, a ready notification
 * where the browser allows one, and the free "Develop now" escape hatch.
 */
export function LabWaiting({ roll, frames, onDevelopNow }: { roll: LabRoll; frames: number; onDevelopNow: () => void }) {
  const now = useNow();
  const shooting = !roll.finishedAt;
  const [perm, setPerm] = useState<Perm>(notifPerm);
  const ask = async () => {
    try { setPerm(await Notification.requestPermission()); } catch { setPerm(notifPerm()); }
  };
  return (
    <div className="flex flex-col gap-4" data-testid="lab-waiting">
      <div className="rounded-[16px] border border-white/10 bg-white/[0.04] p-4">
        <p className="flex items-center gap-2 text-base font-medium" data-testid="lab-waiting-title">
          <Clock className="h-4 w-4 text-amber-300/90" aria-hidden />
          <Bi k={shooting ? "stillShooting" : "inTheLab"} className="ml-1 text-sm font-normal text-white/55" />
        </p>
        {shooting ? (
          <p className="mt-1 text-sm text-white/70">{roll.count} of {roll.size} shot. Finish the roll in Shoot and it goes to the lab {roll.labTime === "1h" ? "for an hour" : "overnight"}.</p>
        ) : (
          <>
            <p className="mt-2 font-mono text-3xl tabular-nums" data-testid="lab-countdown" aria-live="off">{labCountdown(roll.readyAt!, now)}</p>
            <p className="text-sm text-white/70">Ready {labReadyLabel(roll.readyAt!, now)}. Nothing to do: it develops on this device, even offline.</p>
          </>
        )}
        {!shooting && perm !== "unsupported" && (
          perm === "granted"
            ? <p className="mt-3 flex items-center gap-2 text-xs text-white/70" data-testid="lab-notify-on"><BellRing className="h-4 w-4" aria-hidden /> Kinora will let you know when it's ready, while Kinora is open.</p>
            : perm === "default"
              ? <button type="button" onClick={ask} className="mt-3 flex min-h-[44px] items-center gap-2 rounded-full border border-white/30 px-4 text-sm" data-testid="lab-notify"><Bell className="h-4 w-4" aria-hidden /> <Bi k="tellMe" className="ml-1 text-xs text-white/60" /></button>
              : <p className="mt-3 text-xs text-white/60">Notifications are off for this site, so check back {labReadyLabel(roll.readyAt!, now)}.</p>
        )}
      </div>

      {/* undeveloped contact sheet: blank negatives, edge numbers only */}
      <div className="grid grid-cols-3 gap-x-2 gap-y-3 rounded-[12px] bg-black p-3 sm:grid-cols-4 lg:grid-cols-6" data-testid="lab-sheet" aria-label={`${frames} undeveloped frames`}>
        {Array.from({ length: Math.max(frames, 1) }, (_, i) => (
          <div key={i} className="flex flex-col gap-1">
            <span className="lab-neg block aspect-[3/2] rounded-[3px]" aria-hidden />
            <span className="font-mono text-[10px] tracking-wider text-amber-300/70">{String(i + 1).padStart(2, "0")}A</span>
          </div>
        ))}
      </div>

      <details className="rounded-[12px] border border-white/10 px-3 [&_summary]:min-h-[44px]" data-testid="lab-settings">
        <summary className="flex cursor-pointer items-center text-sm text-white/80"><Bi k="labSettings" className="ml-2 text-xs text-white/50" /></summary>
        <div className="flex flex-col gap-2 pb-3">
          <p className="text-xs text-white/65">{STRINGS.developNowNote.en}<span lang="ja" className="block text-white/50">{STRINGS.developNowNote.ja}</span></p>
          <button type="button" onClick={onDevelopNow} className="min-h-[44px] self-start rounded-full bg-white px-4 text-sm font-medium text-black" data-testid="lab-develop-now"><Bi k="developNow" className="ml-2 text-xs text-black/60" /></button>
        </div>
      </details>
    </div>
  );
}
