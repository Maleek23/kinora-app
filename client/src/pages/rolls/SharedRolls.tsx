import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { ArrowLeft, Camera, Check, Copy, Film, ImagePlus, Link2, LogOut, Plus, Share2, Sparkles, Trash2, Users, X } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { siteOrigin } from "@/lib/native/platform";
import { mediaUrl, toJpeg } from "@/lib/community";
import { DEFAULT_PARAMS, LOOKS, type LabParams } from "@/lib/lab/pipeline";
import { gallery, type GalleryItem } from "@/lib/lab/gallery";
import { renderThumb, toPixels } from "@/lib/lab/looklib";
import { qrEncode, drawQr } from "@/lib/qr";
import {
  rollsApi, developChoices, countdown, rollStatus, inviteUrl, personLabel, ROLL_SIZES, FRAME_UPLOAD_EDGE, UPLOAD_BATCH,
  type RollDetail, type RollInvite, type RollSummary,
  nextRollName, type RollAgainInvite,
} from "@/lib/rolls";
import { useCameraLookStrip } from "../lab/cameraLooks";
import { LookDial } from "../lab/ShootDials";
import { RollShare } from "../lab/RollView";
import { lookCode } from "../lab/develop/film";

/**
 * Shared rolls: shoot together, develop together.
 *   /rolls              your rolls, and host a new one
 *   /rolls/:id          one roll: add frames and invite (before), contact sheet (after)
 *   /rolls/join/:code   an invite link
 */

const lookName = (id: string) => LOOKS.find((l) => l.id === id)?.name ?? "Kinora look";
const DEFAULT_LOOK = "kinora-k1";

function Shell({ title, back, children, right }: { title: string; back?: string; children: React.ReactNode; right?: React.ReactNode }) {
  const [, navigate] = useLocation();
  return (
    <div className="darkroom flex min-h-screen flex-col bg-[#0f0f10] pb-24 text-[#ededee]" style={{ colorScheme: "dark" }}>
      <header className="flex items-center gap-2 border-b border-white/10 px-[max(16px,env(safe-area-inset-left))] py-3 pt-[max(12px,env(safe-area-inset-top))]">
        {back && (
          <button type="button" onClick={() => navigate(back)} aria-label="Back" className="-ml-2 flex h-11 w-11 items-center justify-center rounded-full hover:bg-white/10">
            <ArrowLeft className="h-5 w-5" />
          </button>
        )}
        <Users className="h-4 w-4 text-amber-300" aria-hidden />
        <h1 className="min-w-0 truncate text-sm font-medium" data-testid="rolls-title">{title}</h1>
        <span className="ml-auto">{right}</span>
      </header>
      <main className="mx-auto w-full max-w-3xl flex-1 px-[max(16px,env(safe-area-inset-left))] pt-4">{children}</main>
    </div>
  );
}

function SignInFirst({ next, why }: { next: string; why: string }) {
  return (
    <div className="mt-10 rounded-[14px] border border-white/10 bg-white/[0.03] p-5 text-center">
      <Users className="mx-auto h-8 w-8 text-amber-300" aria-hidden />
      <p className="mt-3 text-base font-medium">{why}</p>
      <p className="mt-1 text-sm text-white/60">Shared rolls need an account so your friends know whose frames are whose. It's free.</p>
      <Link href={`/auth?next=${encodeURIComponent(next)}`} className="mt-4 inline-flex rounded-[10px] bg-amber-300 px-4 py-2.5 text-sm font-semibold text-black" data-testid="rolls-signin">
        Sign in or create an account
      </Link>
    </div>
  );
}

/** A big LCD-style counter: frames exposed on the roll. */
function Counter({ exposed, size }: { exposed: number; size: number }) {
  return (
    <div className="flex items-end gap-1 font-mono tabular-nums" aria-label={`${exposed} of ${size} frames exposed`}>
      <span className="text-5xl leading-none text-amber-300">{String(exposed).padStart(2, "0")}</span>
      <span className="pb-1 text-lg text-white/50">/{size}</span>
    </div>
  );
}

function useNow(ms = 30_000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

// ---------------------------------------------------------------- /rolls

export function RollsHome() {
  const { user, isLoading } = useAuth();
  const [, navigate] = useLocation();
  const [data, setData] = useState<{ rolls: RollSummary[]; invites?: RollAgainInvite[]; hostLimit: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const now = useNow();
  const highlight = new URLSearchParams(useSearch()).get("invite");

  const reload = useCallback(() => rollsApi.list().then(setData).catch((e) => setErr(e.message)), []);
  useEffect(() => { if (user) void reload(); }, [user, reload]);
  const answer = async (id: string, yes: boolean) => {
    setBusy(id); setErr(null);
    try {
      if (yes) { await rollsApi.accept(id); navigate(`/rolls/${id}`); }
      else { await rollsApi.decline(id); await reload(); }
    } catch (e) { setErr((e as Error).message); }
    finally { setBusy(null); }
  };

  if (isLoading) return <Shell title="Shared rolls"><p className="py-16 text-center text-sm text-white/50">Loading…</p></Shell>;
  if (!user) return <Shell title="Shared rolls"><SignInFirst next="/rolls" why="Shoot together, develop together" /></Shell>;

  const hosting = data?.rolls.filter((r) => r.host && !r.developed).length ?? 0;
  const atLimit = !!data && data.hostLimit >= 0 && hosting >= data.hostLimit;

  return (
    <Shell title="Shared rolls" right={!creating && (
      <button type="button" onClick={() => setCreating(true)} className="flex items-center gap-1 rounded-full bg-amber-300 px-3 py-1.5 text-xs font-semibold text-black" data-testid="roll-new">
        <Plus className="h-4 w-4" aria-hidden /> Host a roll
      </button>
    )}>
      {creating ? (
        <CreateRoll atLimit={atLimit} onCancel={() => setCreating(false)} onMade={(r) => navigate(`/rolls/${r.id}?new=1`)} />
      ) : (<>
        <section className="rounded-[14px] border border-amber-300/25 bg-amber-300/[0.06] p-4">
          <p className="text-sm font-medium">Shoot together, develop together</p>
          <p className="mt-1 text-xs leading-relaxed text-white/65">
            Start a roll, send the link to friends, and everyone adds frames. Like real film, nobody sees a single frame until it develops. Then everyone gets the whole roll through one look, as a contact sheet and a reveal video.
          </p>
        </section>
        {err && <p role="alert" className="mt-4 text-sm text-red-300">{err}</p>}
        {!!data?.invites?.length && (
          <section className="mt-4 flex flex-col gap-2" aria-label="Invites" data-testid="roll-invites">
            {data.invites.map((inv) => (
              <div key={inv.id} className={`rounded-[12px] border p-3 ${inv.id === highlight ? "border-amber-300 bg-amber-300/[0.10]" : "border-amber-300/30 bg-amber-300/[0.05]"}`} data-testid="roll-again-invite">
                <p className="text-sm"><b className="font-medium">{inv.by || "A friend"}</b> started <b className="font-medium">{inv.name}</b>{inv.from ? <> with everyone from {inv.from}</> : null}.</p>
                <p className="mt-0.5 text-xs text-white/60">{lookName(inv.look)} · {inv.members} {inv.members === 1 ? "person" : "people"} so far · {rollStatus({ developed: false, when: inv.when, exposed: inv.exposed, size: inv.size }, now)}</p>
                <div className="mt-2 flex gap-2">
                  <button type="button" disabled={busy === inv.id} onClick={() => answer(inv.id, true)} className="rounded-[10px] bg-amber-300 px-4 py-2 text-sm font-semibold text-black disabled:opacity-50" data-testid="roll-again-join">Join</button>
                  <button type="button" disabled={busy === inv.id} onClick={() => answer(inv.id, false)} className="rounded-[10px] bg-white/[0.06] px-4 py-2 text-sm" data-testid="roll-again-decline">Not this time</button>
                </div>
              </div>
            ))}
          </section>
        )}
        {!data && !err && <p className="py-10 text-center text-sm text-white/50">Loading your rolls…</p>}
        {data && data.rolls.length === 0 && (
          <div className="mt-8 text-center">
            <Film className="mx-auto h-8 w-8 text-white/30" aria-hidden />
            <p className="mt-2 text-sm text-white/60">No shared rolls yet.</p>
            <button type="button" onClick={() => setCreating(true)} className="mt-4 rounded-[10px] bg-amber-300 px-4 py-2.5 text-sm font-semibold text-black" data-testid="roll-new-empty">Host your first roll</button>
          </div>
        )}
        <ul className="mt-4 flex flex-col gap-2" data-testid="roll-list">
          {data?.rolls.map((r) => (
            <li key={r.id}>
              <Link href={`/rolls/${r.id}`} className="flex items-center gap-3 rounded-[12px] border border-white/10 bg-white/[0.03] p-3 hover:bg-white/[0.06]">
                <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-[10px] font-mono text-sm ${r.developed ? "bg-amber-300 text-black" : "bg-white/[0.06] text-amber-300"}`}>
                  {r.developed ? <Sparkles className="h-5 w-5" aria-hidden /> : `${r.exposed}/${r.size}`}
                </span>
                <span className="min-w-0 flex-1">
                  <b className="flex items-center gap-2 text-sm font-medium">
                    <span className="truncate">{r.name}</span>
                    {r.unseen && <span className="shrink-0 rounded-full bg-amber-300 px-1.5 py-px font-mono text-[10px] font-semibold tracking-wider text-black" data-testid="roll-new-badge">NEW</span>}
                  </b>
                  <span className="block truncate text-xs text-white/55">{lookName(r.look)} · {r.members} {r.members === 1 ? "person" : "people"}{r.host ? " · you host" : ""}</span>
                  <span className={`block text-xs ${r.developed ? "text-amber-300" : "text-white/70"}`}>{rollStatus(r, now)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </>)}
    </Shell>
  );
}

function CreateRoll({ atLimit, onCancel, onMade }: { atLimit: boolean; onCancel: () => void; onMade: (r: RollSummary) => void }) {
  const [name, setName] = useState("");
  const [look, setLook] = useState(DEFAULT_LOOK);
  const [size, setSize] = useState<number>(24);
  const choices = useMemo(() => developChoices(), []);
  const [when, setWhen] = useState(choices.find((c) => c.id === "morning")!.id);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const { strip, thumbFor } = useCameraLookStrip("All");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      const at = choices.find((c) => c.id === when)?.at ?? null;
      onMade(await rollsApi.create({ name: name.trim(), look, size, developAt: at }));
    } catch (x) { setErr((x as Error).message); setBusy(false); }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-5" data-testid="roll-create">
      {atLimit && (
        <p className="rounded-[12px] border border-amber-300/30 bg-amber-300/[0.08] p-3 text-xs text-white/80" data-testid="roll-limit">
          Free hosts one roll at a time. Develop or delete the one you're hosting, or <Link href="/upgrade" className="text-amber-300 underline">go Plus</Link> to host as many as you like. Joining friends' rolls is always free.
        </p>
      )}
      <label className="flex flex-col gap-1.5">
        <span className="text-xs text-white/60">Name the roll</span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required placeholder="Lagos weekend, Ada's birthday…"
          className="rounded-[10px] border border-white/15 bg-white/[0.04] px-3 py-3 text-base outline-none focus:border-amber-300" data-testid="roll-name" />
      </label>

      <div>
        <p className="mb-2 text-xs text-white/60">The roll's look: every frame develops through it</p>
        <LookDial looks={strip.map((l) => ({ id: l.id, label: l.name, thumb: thumbFor(l.id) }))} value={look} onChange={setLook} />
        <p className="mt-1 text-center text-sm" data-testid="roll-create-look">{lookName(look)}</p>
      </div>

      <fieldset>
        <legend className="mb-2 text-xs text-white/60">Exposures</legend>
        <div className="grid grid-cols-3 gap-2">
          {ROLL_SIZES.map((n) => (
            <button key={n} type="button" onClick={() => setSize(n)} aria-pressed={size === n}
              className={`rounded-[10px] py-3 font-mono text-lg ${size === n ? "bg-amber-300 text-black" : "bg-white/[0.06] text-white/80"}`} data-testid={`roll-size-${n}`}>{n}</button>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-2 text-xs text-white/60">It develops</legend>
        <div className="grid grid-cols-2 gap-2">
          {choices.map((c) => (
            <button key={c.id} type="button" onClick={() => setWhen(c.id)} aria-pressed={when === c.id}
              className={`flex flex-col items-start rounded-[10px] px-3 py-2.5 text-left ${when === c.id ? "bg-amber-300 text-black" : "bg-white/[0.06] text-white/85"}`} data-testid={`roll-when-${c.id}`}>
              <b className="text-sm font-semibold">{c.label}</b>
              <span className={`text-xs ${when === c.id ? "text-black/70" : "text-white/55"}`}>{c.sub}</span>
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs text-white/50">As the host you can always develop it early.</p>
      </fieldset>

      {err && <p role="alert" className="text-sm text-red-300">{err}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={onCancel} className="flex-1 rounded-[10px] bg-white/[0.06] py-3 text-sm">Cancel</button>
        <button type="submit" disabled={busy || !name.trim()} className="flex-[2] rounded-[10px] bg-amber-300 py-3 text-sm font-semibold text-black disabled:opacity-50" data-testid="roll-create-submit">
          {busy ? "Loading the roll…" : "Load the roll"}
        </button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------- /rolls/join/:code

export function RollJoin({ code }: { code: string }) {
  const { user, isLoading } = useAuth();
  const [, navigate] = useLocation();
  const [inv, setInv] = useState<RollInvite | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const now = useNow();

  useEffect(() => { rollsApi.invite(code).then(setInv).catch((e) => setErr(e.message)); }, [code, user?.id]);
  useEffect(() => { if (inv?.joined) navigate(`/rolls/${inv.id}`, { replace: true }); }, [inv, navigate]);

  const join = async () => {
    setBusy(true); setErr(null);
    try { const r = await rollsApi.join(code); navigate(`/rolls/${r.id}`); }
    catch (e) { setErr((e as Error).message); setBusy(false); }
  };

  return (
    <Shell title="You're invited">
      {err && !inv && <p role="alert" className="mt-10 text-center text-sm text-red-300">{err}</p>}
      {!inv && !err && <p className="py-16 text-center text-sm text-white/50">Opening the invite…</p>}
      {inv && (
        <div className="mt-4 rounded-[16px] border border-amber-300/25 bg-gradient-to-b from-amber-300/[0.08] to-transparent p-5 text-center" data-testid="roll-invite">
          <p className="font-mono text-[11px] tracking-[0.2em] text-amber-300/90">SHARED ROLL · {lookCode(lookName(inv.look))}</p>
          <h2 className="mt-2 text-2xl font-semibold">{inv.name}</h2>
          <p className="mt-1 text-sm text-white/65">{inv.host.name ? `${inv.host.name} is hosting` : "A friend is hosting"} · {lookName(inv.look)}</p>
          <div className="mt-5 flex justify-center"><Counter exposed={inv.exposed} size={inv.size} /></div>
          <p className="mt-2 text-xs text-white/60">{inv.members} {inv.members === 1 ? "person" : "people"} · {rollStatus({ ...inv, when: inv.when }, now)}</p>
          <p className="mx-auto mt-4 max-w-sm text-xs leading-relaxed text-white/55">
            {inv.developed
              ? "This roll has developed. Join to see every frame through its look, and save the contact sheet and reveal video."
              : "Add your frames to the roll. Nobody sees any of them until it develops, then everyone gets the whole roll. Only the photos you add are uploaded; their location and camera data are removed."}
          </p>
          {isLoading ? null : !user ? (
            <Link href={`/auth?next=${encodeURIComponent(`/rolls/join/${code}`)}`} className="mt-5 inline-flex rounded-[10px] bg-amber-300 px-5 py-3 text-sm font-semibold text-black" data-testid="roll-join-signin">
              Sign in to join
            </Link>
          ) : inv.full ? (
            <p className="mt-5 text-sm text-white/70">This roll is full of people.</p>
          ) : (
            <button type="button" onClick={join} disabled={busy} className="mt-5 rounded-[10px] bg-amber-300 px-6 py-3 text-sm font-semibold text-black disabled:opacity-50" data-testid="roll-join">
              {busy ? "Joining…" : inv.developed ? "Join and see the roll" : "Join the roll"}
            </button>
          )}
          {err && <p role="alert" className="mt-3 text-sm text-red-300">{err}</p>}
        </div>
      )}
    </Shell>
  );
}

// ---------------------------------------------------------------- /rolls/:id

export function RollScreen({ id }: { id: string }) {
  const { user, isLoading } = useAuth();
  const [roll, setRoll] = useState<RollDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const now = useNow(15_000);

  const load = useCallback(() => rollsApi.get(id).then((r) => { setRoll(r); setErr(null); }).catch((e) => setErr(e.message)), [id]);
  useEffect(() => { if (user) void load(); }, [user, load]);
  // While it waits, check in now and then (others add frames; the host may develop it), and right when it's due.
  useEffect(() => {
    if (!roll || roll.developed) return;
    const t = setInterval(() => void load(), 30_000);
    const due = roll.when ? roll.when - Date.now() : -1;
    const d = due > 0 && due < 6 * 3600_000 ? setTimeout(() => void load(), due + 1500) : null;
    return () => { clearInterval(t); if (d) clearTimeout(d); };
  }, [roll, load]);

  if (isLoading) return <Shell title="Shared roll" back="/rolls"><p className="py-16 text-center text-sm text-white/50">Loading…</p></Shell>;
  if (!user) return <Shell title="Shared roll"><SignInFirst next={`/rolls/${id}`} why="Sign in to see this roll" /></Shell>;
  if (!roll) return <Shell title="Shared roll" back="/rolls">{err ? <p role="alert" className="mt-10 text-center text-sm text-red-300">{err}</p> : <p className="py-16 text-center text-sm text-white/50">Loading the roll…</p>}</Shell>;

  return (
    <Shell title={roll.name} back="/rolls" right={<span className="font-mono text-xs text-white/60">{roll.exposed}/{roll.size}</span>}>
      {roll.developed ? <Developed roll={roll} onChange={load} /> : <Waiting roll={roll} now={now} onChange={load} />}
    </Shell>
  );
}

function Waiting({ roll, now, onChange }: { roll: RollDetail; now: number; onChange: () => Promise<void> }) {
  const [, navigate] = useLocation();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const pick = useRef<HTMLInputElement>(null), shoot = useRef<HTMLInputElement>(null);
  const left = roll.size - roll.exposed;

  const add = async (list: FileList | null) => {
    if (!list?.length) return;
    const files = Array.from(list).slice(0, left);
    setBusy("add"); setMsg(null);
    let added = 0, full = false;
    try {
      for (let i = 0; i < files.length; i += UPLOAD_BATCH) {
        setMsg(`Exposing frames · ${Math.min(i + UPLOAD_BATCH, files.length)}/${files.length}`);
        // Shrink on the device first (quicker upload); files the browser can't read (some HEIC) go as they are
        const batch = await Promise.all(files.slice(i, i + UPLOAD_BATCH).map((f) => toJpeg(f, FRAME_UPLOAD_EDGE, 0.9).catch(() => f)));
        const r = await rollsApi.addFrames(roll.id, batch);
        added += r.added; full = r.full;
        if (full) break;
      }
      setMsg(`${added} frame${added === 1 ? "" : "s"} exposed.${full ? " The roll is full." : ""} You'll see them when it develops.`);
    } catch (e) { setMsg((e as Error).message); }
    finally {
      setBusy(null);
      if (pick.current) pick.current.value = ""; if (shoot.current) shoot.current.value = "";
      await onChange();
    }
  };

  const developNow = async () => {
    if (!confirm(`Develop "${roll.name}" now? Nobody can add frames after that.`)) return;
    setBusy("develop");
    try { await rollsApi.develop(roll.id); await onChange(); } catch (e) { setMsg((e as Error).message); } finally { setBusy(null); }
  };
  const del = async () => {
    if (!confirm(`Delete "${roll.name}" and every frame on it, for everyone? This can't be undone.`)) return;
    try { await rollsApi.remove(roll.id); navigate("/rolls"); } catch (e) { setMsg((e as Error).message); }
  };
  const leave = async () => {
    if (!confirm(`Leave "${roll.name}"? Your ${roll.mine} frame${roll.mine === 1 ? "" : "s"} leave with you.`)) return;
    try { await rollsApi.leave(roll.id); navigate("/rolls"); } catch (e) { setMsg((e as Error).message); }
  };

  return (
    <div className="flex flex-col gap-4">
      <section className="rounded-[16px] border border-white/10 bg-black p-5" data-testid="roll-waiting">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-mono text-[11px] tracking-[0.2em] text-amber-300/90">{lookName(roll.look).toUpperCase()}</p>
            <div className="mt-3"><Counter exposed={roll.exposed} size={roll.size} /></div>
            <p className="mt-2 text-xs text-white/60">frames exposed · {roll.mine} by you</p>
          </div>
          <div className="text-right">
            <p className="text-[11px] uppercase tracking-wider text-white/45">Develops</p>
            <p className="mt-1 font-mono text-lg text-white" data-testid="roll-countdown">{roll.when ? (roll.when > now ? countdown(roll.when - now) : "now") : "on cue"}</p>
            <p className="text-xs text-white/50">{roll.when ? new Date(roll.when).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" }) : "when the host says"}</p>
          </div>
        </div>
        {/* Undeveloped strip: one dark cell per exposure */}
        <div className="mt-4 grid grid-cols-12 gap-[3px]" aria-hidden>
          {Array.from({ length: roll.size }, (_, i) => (
            <span key={i} className={`aspect-[2/3] rounded-[2px] ${i < roll.exposed ? "bg-gradient-to-b from-[#3a2214] to-[#1c120c]" : "bg-white/[0.05]"}`} />
          ))}
        </div>
        <p className="mt-3 text-xs text-white/50">Like film, nobody sees a frame until the roll develops, not even their own.</p>
      </section>

      <section className="grid grid-cols-2 gap-2">
        <button type="button" disabled={!!busy || left <= 0} onClick={() => shoot.current?.click()} className="flex items-center justify-center gap-2 rounded-[12px] bg-amber-300 py-3.5 text-sm font-semibold text-black disabled:opacity-50" data-testid="roll-shoot">
          <Camera className="h-5 w-5" aria-hidden /> Shoot a frame
        </button>
        <button type="button" disabled={!!busy || left <= 0} onClick={() => pick.current?.click()} className="flex items-center justify-center gap-2 rounded-[12px] bg-white/[0.08] py-3.5 text-sm font-medium disabled:opacity-50" data-testid="roll-add">
          <ImagePlus className="h-5 w-5" aria-hidden /> Add photos
        </button>
        <input ref={shoot} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void add(e.target.files)} />
        <input ref={pick} type="file" accept="image/*" multiple className="hidden" onChange={(e) => void add(e.target.files)} data-testid="roll-file" />
      </section>
      {left <= 0 && <p className="text-center text-sm text-amber-300">The roll is full. {roll.when ? "It develops on time." : roll.host ? "Develop it when you're ready." : "The host develops it."}</p>}
      {msg && <p role="status" className="text-center text-xs text-white/70" data-testid="roll-msg">{msg}</p>}

      <Invite roll={roll} />
      <People roll={roll} onChange={onChange} />

      <section className="flex flex-wrap gap-2 pb-6">
        {roll.host ? (<>
          <button type="button" disabled={!!busy || roll.exposed === 0} onClick={developNow} className="flex items-center gap-2 rounded-[10px] bg-white/[0.08] px-4 py-2.5 text-sm disabled:opacity-50" data-testid="roll-develop-now">
            <Sparkles className="h-4 w-4 text-amber-300" aria-hidden /> Develop now
          </button>
          <button type="button" onClick={del} className="flex items-center gap-2 rounded-[10px] px-4 py-2.5 text-sm text-red-300 hover:bg-red-400/10" data-testid="roll-delete">
            <Trash2 className="h-4 w-4" aria-hidden /> Delete roll
          </button>
        </>) : (
          <button type="button" onClick={leave} className="flex items-center gap-2 rounded-[10px] px-4 py-2.5 text-sm text-white/70 hover:bg-white/[0.06]" data-testid="roll-leave">
            <LogOut className="h-4 w-4" aria-hidden /> Leave roll
          </button>
        )}
      </section>
    </div>
  );
}

function Invite({ roll }: { roll: RollDetail }) {
  const url = inviteUrl(siteOrigin(), roll.code);
  const [copied, setCopied] = useState(false);
  const [qr, setQr] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!qr || !canvas.current) return;
    const ctx = canvas.current.getContext("2d")!;
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, 220, 220);
    drawQr(ctx, qrEncode(url), 10, 10, 200);
  }, [qr, url]);
  const share = async () => {
    const text = `Join my shared roll "${roll.name}" on Kinora. We all shoot, then it develops for everyone at once.`;
    if (navigator.share) { try { await navigator.share({ title: roll.name, text, url }); return; } catch { /* closed: fall back to copy */ } }
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* clipboard blocked: the link is on screen */ }
  };
  const copy = async () => { try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* shown below */ } };
  return (
    <section className="rounded-[14px] border border-white/10 bg-white/[0.03] p-4" data-testid="roll-invite-box">
      <p className="flex items-center gap-2 text-sm font-medium"><Link2 className="h-4 w-4 text-amber-300" aria-hidden /> Invite friends</p>
      <p className="mt-1 text-xs text-white/55">Anyone with this link can join the roll and add frames (up to 20 people).</p>
      <p className="mt-3 truncate rounded-[8px] bg-black/50 px-3 py-2 font-mono text-xs text-white/80" data-testid="roll-invite-url">{url}</p>
      <div className="mt-2 grid grid-cols-3 gap-2">
        <button type="button" onClick={share} className="flex items-center justify-center gap-1.5 rounded-[10px] bg-amber-300 py-2.5 text-xs font-semibold text-black" data-testid="roll-share-link"><Share2 className="h-4 w-4" aria-hidden /> Send</button>
        <button type="button" onClick={copy} className="flex items-center justify-center gap-1.5 rounded-[10px] bg-white/[0.08] py-2.5 text-xs" data-testid="roll-copy-link">{copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />} {copied ? "Copied" : "Copy"}</button>
        <button type="button" onClick={() => setQr((v) => !v)} aria-pressed={qr} className="rounded-[10px] bg-white/[0.08] py-2.5 text-xs">QR code</button>
      </div>
      {qr && <canvas ref={canvas} width={220} height={220} className="mx-auto mt-3 block rounded-[8px]" aria-label="QR code for the invite link" data-testid="roll-qr" />}
    </section>
  );
}

function People({ roll, onChange }: { roll: RollDetail; onChange: () => Promise<void> }) {
  const remove = async (pid: number, label: string) => {
    if (!confirm(`Remove ${label} from the roll? Their frames are removed too.`)) return;
    try { await rollsApi.removePerson(roll.id, pid); await onChange(); } catch (e) { alert((e as Error).message); }
  };
  return (
    <section className="rounded-[14px] border border-white/10 bg-white/[0.03] p-4" data-testid="roll-people">
      <p className="text-sm font-medium">{roll.people.length} on this roll</p>
      <ul className="mt-2 flex flex-col gap-1.5">
        {roll.people.map((p, i) => {
          const label = personLabel(p, i);
          return (
            <li key={p.id} className="flex items-center gap-2 text-sm">
              {p.avatarUrl ? <img src={mediaUrl(p.avatarUrl)} alt="" className="h-7 w-7 rounded-full object-cover" /> : <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-xs">{label.replace(/^@/, "").slice(0, 1).toUpperCase()}</span>}
              <span className="min-w-0 flex-1 truncate">{label}{p.host && <span className="ml-1.5 text-xs text-amber-300">host</span>}</span>
              <span className="font-mono text-xs text-white/55">{p.frames} {p.frames === 1 ? "frame" : "frames"}</span>
              {roll.host && !p.me && (
                <button type="button" onClick={() => remove(p.id, label)} aria-label={`Remove ${label}`} className="flex h-8 w-8 items-center justify-center rounded-full text-white/50 hover:bg-white/10"><X className="h-4 w-4" /></button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** The developed roll: every frame through the roll's look, with who shot it. */
function Developed({ roll, onChange }: { roll: RollDetail; onChange: () => Promise<void> }) {
  const [, navigate] = useLocation();
  const [items, setItems] = useState<GalleryItem[]>([]);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [loaded, setLoaded] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  const params = useMemo<LabParams>(() => ({ ...DEFAULT_PARAMS, look: roll.look }), [roll.look]);
  const byName = useMemo(() => new Map(roll.people.map((p, i) => [p.id, personLabel(p, i)])), [roll.people]);
  const key = roll.frames.map((f) => f.id).join("|");

  // The grid uses each frame's small copy (about a tenth of the bytes), rendered through the roll's look on this device.
  // Full frames are fetched only when someone saves, shares or opens one in Develop.
  const fullCache = useRef(new Map<string, Blob>());
  const fullItem = useCallback(async (f: RollDetail["frames"][number], n: number): Promise<GalleryItem> => {
    let blob = fullCache.current.get(f.id);
    if (!blob) {
      const r = await fetch(mediaUrl(f.url), { credentials: "include" });
      if (!r.ok) throw new Error("Couldn't load a frame. Try again.");
      blob = await r.blob(); fullCache.current.set(f.id, blob);
    }
    return { id: `sr-${f.id}`, name: `${roll.name} ${n}`, created: f.createdAt, blob, params, rollName: roll.name };
  }, [roll.name, params]);
  const fullItems = useCallback(async () => {
    const out: GalleryItem[] = [];
    for (const [i, f] of roll.frames.entries()) out.push(await fullItem(f, i + 1));
    return out;
  }, [roll.frames, fullItem]);

  useEffect(() => {
    let alive = true;
    (async () => {
      const out: GalleryItem[] = [];
      for (const f of roll.frames) {
        if (!alive) return;
        try {
          const r = await fetch(mediaUrl(f.thumb ?? f.url), { credentials: "include" });
          if (!r.ok) continue;
          const blob = await r.blob();
          const it: GalleryItem = { id: `sr-${f.id}`, name: `${roll.name} ${out.length + 1}`, created: f.createdAt, blob, params, rollName: roll.name };
          out.push(it);
          if (alive) { setItems([...out]); setLoaded(out.length); }
          const url = renderThumb(await toPixels(blob, 420), params, null);
          if (alive) setThumbs((t) => ({ ...t, [it.id]: url }));
        } catch { /* leave that slot blank */ }
        await new Promise((res) => setTimeout(res, 0));
      }
    })();
    return () => { alive = false; };
  }, [key, params]); // eslint-disable-line react-hooks/exhaustive-deps

  const openInDevelop = async (i: number) => {
    try {
      setMsg("Getting the full photo…");
      const it = await fullItem(roll.frames[i], i + 1);
      await gallery.put({ ...it, rollName: undefined });
      navigate(`/lab?photo=${encodeURIComponent(it.id)}`);
    } catch (e) { setMsg((e as Error).message); }
  };
  const saveAll = async () => {
    try {
      setMsg("Getting the full photos…");
      const all = await fullItems();
      for (const it of all) await gallery.put({ ...it, rollName: undefined });
      setMsg(`${all.length} frames added to your Library.`);
    } catch (e) { setMsg((e as Error).message); }
  };
  const removeFrame = async (fid: string) => {
    if (!confirm("Remove this frame from the roll for everyone?")) return;
    try { await rollsApi.removeFrame(roll.id, fid); await onChange(); } catch (e) { setMsg((e as Error).message); }
  };
  const del = async () => {
    if (!confirm(`Delete "${roll.name}" and every frame on it, for everyone? This can't be undone.`)) return;
    try { await rollsApi.remove(roll.id); navigate("/rolls"); } catch (e) { setMsg((e as Error).message); }
  };
  const leave = async () => {
    if (!confirm(`Leave "${roll.name}"? Your frames leave with you.`)) return;
    try { await rollsApi.leave(roll.id); navigate("/rolls"); } catch (e) { setMsg((e as Error).message); }
  };

  const meta = {
    rollName: roll.name, lookName: lookName(roll.look), lookCode: lookCode(lookName(roll.look)),
    date: new Date(roll.developedAt ?? roll.when ?? Date.now()).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }),
    link: siteOrigin(), total: roll.frames.length,
  };

  return (
    <div className="flex flex-col gap-4 pb-6" data-testid="roll-developed">
      <section className="text-center">
        <p className="font-mono text-[11px] tracking-[0.2em] text-amber-300">DEVELOPED · {lookName(roll.look).toUpperCase()}</p>
        <p className="mt-1 text-sm text-white/65">{roll.frames.length} frames by {roll.people.length} {roll.people.length === 1 ? "person" : "people"}</p>
        {loaded < roll.frames.length && <p className="mt-1 font-mono text-xs text-white/50" role="status">Printing · {loaded}/{roll.frames.length}</p>}
      </section>

      {roll.frames.length === 0 && <p className="py-10 text-center text-sm text-white/60">This roll developed with no frames on it.</p>}

      <div className="grid grid-cols-2 gap-x-2 gap-y-3 rounded-[12px] bg-black p-3 sm:grid-cols-3" data-testid="roll-contact-sheet">
        {roll.frames.map((f, i) => {
          const it = items.find((x) => x.id === `sr-${f.id}`);
          const src = it && thumbs[it.id];
          return (
            <div key={f.id} className="group relative flex flex-col gap-1">
              <button type="button" disabled={!it} onClick={() => openInDevelop(i)} aria-label={`Open frame ${i + 1} in Develop`} className="relative block aspect-[3/2] overflow-hidden rounded-[3px] bg-white/5">
                {src ? <img src={src} alt="" className="h-full w-full object-cover" draggable={false} /> : <span className="absolute inset-0 animate-pulse bg-gradient-to-b from-[#3a2214] to-[#1c120c]" aria-hidden />}
              </button>
              <span className="flex items-center justify-between font-mono text-[10px] tracking-wider">
                <span className="text-amber-300/80">{String(i + 1).padStart(2, "0")}A</span>
                <span className="truncate pl-2 text-white/50">{byName.get(f.by) ?? "Friend"}</span>
              </span>
              {(f.mine || roll.host) && (
                <button type="button" onClick={() => removeFrame(f.id)} aria-label={`Remove frame ${i + 1}`} className="absolute right-1 top-1 hidden h-7 w-7 items-center justify-center rounded-full bg-black/70 text-white/80 group-hover:flex"><X className="h-3.5 w-3.5" /></button>
              )}
            </div>
          );
        })}
      </div>

      {items.length > 0 && items.length === roll.frames.length && (<>
        <div className="-mx-[max(16px,env(safe-area-inset-left))]"><RollShare frames={items} meta={meta} resolve={fullItems} /></div>
        <button type="button" onClick={saveAll} className="rounded-[10px] bg-white/[0.08] py-3 text-sm" data-testid="roll-to-library">Add every frame to my Library</button>
        <RollAgain roll={roll} />
      </>)}
      {msg && <p role="status" className="text-center text-xs text-white/70">{msg}</p>}

      <section className="flex flex-wrap gap-2">
        {roll.host ? (
          <button type="button" onClick={del} className="flex items-center gap-2 rounded-[10px] px-4 py-2.5 text-sm text-red-300 hover:bg-red-400/10"><Trash2 className="h-4 w-4" aria-hidden /> Delete roll</button>
        ) : (
          <button type="button" onClick={leave} className="flex items-center gap-2 rounded-[10px] px-4 py-2.5 text-sm text-white/70 hover:bg-white/[0.06]"><LogOut className="h-4 w-4" aria-hidden /> Leave roll</button>
        )}
      </section>
    </div>
  );
}

/** "Roll again with the same people": start the next roll and invite everyone from this one (they accept or decline). */
function RollAgain({ roll }: { roll: RollDetail }) {
  const [, navigate] = useLocation();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(() => nextRollName(roll.name));
  const choices = useMemo(() => developChoices(), []);
  const [when, setWhen] = useState<string>("morning");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const others = roll.people.filter((p) => !p.me).length;
  const go = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await rollsApi.again(roll.id, { name: name.trim(), size: roll.size, developAt: choices.find((c) => c.id === when)?.at ?? null });
      navigate(`/rolls/${r.id}?new=1`);
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="flex items-center justify-center gap-2 rounded-[12px] border border-amber-300/40 bg-amber-300/[0.08] py-3.5 text-sm font-semibold text-amber-200" data-testid="roll-again">
        <Film className="h-4 w-4" aria-hidden /> Roll again{others ? ` with the same ${others === 1 ? "person" : `${others} people`}` : ""}
      </button>
    );
  }
  return (
    <section className="flex flex-col gap-3 rounded-[14px] border border-amber-300/30 bg-amber-300/[0.06] p-4" data-testid="roll-again-form">
      <p className="text-sm font-medium">Next roll, same people</p>
      <p className="text-xs text-white/60">{others ? `${others === 1 ? "Your friend gets" : `All ${others} get`} an invite to join. Same look and ${roll.size} exposures.` : "Same look and size. Invite people with the link once it's loaded."}</p>
      <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} aria-label="Name the next roll" className="rounded-[10px] border border-white/15 bg-black/40 px-3 py-2.5 text-base outline-none focus:border-amber-300" data-testid="roll-again-name" />
      <div className="grid grid-cols-2 gap-2">
        {choices.map((c) => (
          <button key={c.id} type="button" onClick={() => setWhen(c.id)} aria-pressed={when === c.id}
            className={`flex flex-col items-start rounded-[10px] px-3 py-2 text-left ${when === c.id ? "bg-amber-300 text-black" : "bg-white/[0.06] text-white/85"}`}>
            <b className="text-sm font-semibold">{c.label}</b>
            <span className={`text-xs ${when === c.id ? "text-black/70" : "text-white/55"}`}>{c.sub}</span>
          </button>
        ))}
      </div>
      {err && <p role="alert" className="text-sm text-red-300">{err}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={() => setOpen(false)} className="flex-1 rounded-[10px] bg-white/[0.06] py-2.5 text-sm">Cancel</button>
        <button type="button" disabled={busy || !name.trim()} onClick={go} className="flex-[2] rounded-[10px] bg-amber-300 py-2.5 text-sm font-semibold text-black disabled:opacity-50" data-testid="roll-again-submit">{busy ? "Loading…" : "Load the next roll"}</button>
      </div>
    </section>
  );
}
