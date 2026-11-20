import { dayOf, type ActiveDay } from "./store";

/**
 * Retention by sign-up week (UTC, weeks start Monday):
 *
 *   signups       accounts created that week
 *   exportedDay1  exported a photo, video or LUT within 24 hours of signing up
 *   week1         came back on any of days 1-7 after their sign-up day
 *   week4         came back on any of days 22-28 after their sign-up day
 *
 * A week-1 or week-4 rate only counts people whose window has fully passed
 * (`eligible`); until then the cell shows how many are still to come.
 */

export interface CohortUser { id: number; createdAt: number; firstExportAt: number | null }
export interface Rate { returned: number; eligible: number }
export interface CohortRow { week: string; signups: number; exportedDay1: number; week1: Rate; week4: Rate }
export interface RetentionReport {
  rows: CohortRow[];
  totals: Omit<CohortRow, "week">;
  /** People active today, in the last 7 days and in the last 28 days (UTC days). */
  active: { today: number; last7: number; last28: number };
}

const DAY = 86400000;
const dayNum = (day: string) => Math.floor(Date.parse(day + "T00:00:00Z") / DAY);
/** The Monday (UTC) of the week a time falls in, as YYYY-MM-DD. */
export function weekOf(t: number): string {
  const d = new Date(t), dow = (d.getUTCDay() + 6) % 7;
  return dayOf(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - dow * DAY);
}

export function buildRetention(users: CohortUser[], activity: ActiveDay[], now = Date.now(), weeks = 12): RetentionReport {
  const today = Math.floor(now / DAY);
  const firstWeek = weekOf(now - (weeks - 1) * 7 * DAY);
  const days = new Map<number, Set<number>>();
  for (const a of activity) { let s = days.get(a.userId); if (!s) days.set(a.userId, (s = new Set())); s.add(dayNum(a.day)); }
  const backWithin = (id: number, start: number, from: number, to: number) => {
    const s = days.get(id); if (!s) return false;
    for (let d = start + from; d <= start + to; d++) if (s.has(d)) return true;
    return false;
  };

  const rows = new Map<string, CohortRow>();
  for (const u of users) {
    const week = weekOf(u.createdAt);
    if (week < firstWeek) continue;
    let r = rows.get(week);
    if (!r) rows.set(week, (r = { week, signups: 0, exportedDay1: 0, week1: { returned: 0, eligible: 0 }, week4: { returned: 0, eligible: 0 } }));
    r.signups++;
    if (u.firstExportAt != null && u.firstExportAt >= u.createdAt && u.firstExportAt - u.createdAt <= DAY) r.exportedDay1++;
    const start = Math.floor(u.createdAt / DAY);
    if (today > start + 7) { r.week1.eligible++; if (backWithin(u.id, start, 1, 7)) r.week1.returned++; }
    if (today > start + 28) { r.week4.eligible++; if (backWithin(u.id, start, 22, 28)) r.week4.returned++; }
  }

  const list = [...rows.values()].sort((a, b) => b.week.localeCompare(a.week));
  const totals = { signups: 0, exportedDay1: 0, week1: { returned: 0, eligible: 0 }, week4: { returned: 0, eligible: 0 } };
  for (const r of list) {
    totals.signups += r.signups; totals.exportedDay1 += r.exportedDay1;
    totals.week1.returned += r.week1.returned; totals.week1.eligible += r.week1.eligible;
    totals.week4.returned += r.week4.returned; totals.week4.eligible += r.week4.eligible;
  }
  const activeSince = (n: number) => new Set(activity.filter((a) => dayNum(a.day) > today - n).map((a) => a.userId)).size;
  return { rows: list, totals, active: { today: activeSince(1), last7: activeSince(7), last28: activeSince(28) } };
}
