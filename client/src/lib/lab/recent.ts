/**
 * "Continue where you left off": the last photo opened in Develop, with the
 * name of the look it had, so Home can offer it back. Kept in localStorage on
 * this device, like the photos themselves.
 */
const KEY = "kinora.lastEdit.v1";

export interface LastEdit { id: string; name: string; look: string; at: number }

export const lastEdit = {
  get(): LastEdit | null {
    try {
      const v = JSON.parse(localStorage.getItem(KEY) || "null");
      return v && typeof v.id === "string" ? v as LastEdit : null;
    } catch { return null; }
  },
  set(e: Omit<LastEdit, "at">) {
    try { localStorage.setItem(KEY, JSON.stringify({ ...e, at: Date.now() })); } catch { /* storage blocked */ }
  },
};

/** "just now", "12 min ago", "3 h ago", "yesterday", "4 Nov". */
export function ago(t: number, now = Date.now()): string {
  const m = Math.round((now - t) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  if (h < 48) return "yesterday";
  return new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}
