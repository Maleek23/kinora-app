import { storage } from "../../core/storage";
import { logger } from "../../utils/logger";
import { publicUrl } from "../../utils/site";
import { emailStore } from "../email/sendStore";
import { sendRollAgain, sendRollDeveloped, type SendResult } from "../email/transactional";
import { communityStore } from "../community/store";
import { rollStore as rs, type SharedRoll } from "./store";

/**
 * "Your roll developed": one email to everyone on a shared roll when it
 * develops. The roll is claimed first (notified_at), so however many servers
 * or sweeps race, each roll's notice goes out once.
 *
 *  - The host taps Develop now: everyone except the host.
 *  - A timed roll's develop time passes: the sweep (every minute) emails everyone.
 *
 * Without RESEND_API_KEY nothing is sent (the send helper says why); the claim
 * still happens, so a later key doesn't email about old rolls. Rolls that
 * developed more than a day ago are never emailed.
 */

type Mailer = (to: string, opts: { rollName: string; frames: number; people: number; url: string }) => Promise<SendResult>;
let mailer: Mailer = sendRollDeveloped;
/** Tests swap in a spy. */
export function setRollMailer(m: Mailer | null) { mailer = m ?? sendRollDeveloped; }

const DAY = 86400000;

export async function notifyDeveloped(r: SharedRoll, opts: { except?: number; now?: number } = {}) {
  const now = opts.now ?? Date.now();
  const out = { claimed: false, sent: 0, skipped: 0 };
  if (!(await rs.claimNotify(r.id, now))) return out;
  out.claimed = true;
  const [members, frames] = await Promise.all([rs.members(r.id), rs.frameCount(r.id)]);
  const msg = { rollName: r.name, frames, people: members.length, url: `${publicUrl()}/rolls/${r.id}` };
  for (const m of members) {
    if (m.userId === opts.except) continue;
    try {
      const u = await storage.getUser(m.userId);
      const to = u?.email?.trim().toLowerCase();
      if (!to || (await emailStore.isSuppressed(to))) { out.skipped++; continue; }
      const res = await mailer(to, msg);
      if (res.sent) out.sent++; else out.skipped++;
    } catch (e) {
      out.skipped++;
      logger.error(`[rolls] develop email for roll ${r.id} failed`, e);
    }
  }
  return out;
}

/** Timed rolls whose develop time has passed (in the last day) and haven't been announced. */
export async function sweepDevelopedRolls(now = Date.now()) {
  let rolls = 0;
  for (const r of await rs.dueForNotify(now, now - DAY)) {
    const res = await notifyDeveloped(r, { now });
    if (res.claimed) rolls++;
  }
  return { rolls };
}

let timer: NodeJS.Timeout | null = null;
export function startRollNotifier() {
  if (timer || process.env.NODE_ENV === "test") return;
  timer = setInterval(() => { void sweepDevelopedRolls().catch((e) => logger.error("[rolls] develop sweep failed", e)); }, 60_000);
  timer.unref?.();
}

type AgainMailer = (to: string, opts: { by: string | null; rollName: string; fromRoll: string; url: string }) => Promise<SendResult>;
let againMailer: AgainMailer = sendRollAgain;
/** Tests swap in a spy. */
export function setRollAgainMailer(m: AgainMailer | null) { againMailer = m ?? sendRollAgain; }

/** One email per invited person when someone starts the next roll with the same group (unsubscribed addresses skipped). */
export async function notifyRollAgain(r: SharedRoll, inviterId: number, invitees: number[], fromRoll: string) {
  const out = { sent: 0, skipped: 0 };
  const p = await communityStore.profileByUser(inviterId);
  const by = p?.displayName || (p?.handle ? `@${p.handle}` : null);
  const msg = { by, rollName: r.name, fromRoll, url: `${publicUrl()}/rolls?invite=${r.id}` };
  for (const id of invitees) {
    try {
      const to = (await storage.getUser(id))?.email?.trim().toLowerCase();
      if (!to || (await emailStore.isSuppressed(to))) { out.skipped++; continue; }
      const res = await againMailer(to, msg);
      if (res.sent) out.sent++; else out.skipped++;
    } catch (e) { out.skipped++; logger.error(`[rolls] roll-again email for ${r.id} failed`, e); }
  }
  return out;
}
