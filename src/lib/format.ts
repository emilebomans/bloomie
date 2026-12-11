// Display helpers shared by every screen.

export function fmtDuration(seconds: number | null | undefined): string {
  if (!seconds || seconds <= 0) return "";
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
}

/** Hours and minutes, for totals: "5h 20" or "45 min". */
export function fmtHours(seconds: number): string {
  const m = Math.round(seconds / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}`;
}

export function fmtKm(metres: number | null | undefined, digits = 1): string {
  if (!metres || metres <= 0) return "";
  return `${(metres / 1000).toFixed(digits)} km`;
}

/** Pace from speed in m/s, "4:50". */
export function fmtPace(mps: number | null | undefined): string {
  if (!mps || mps <= 0) return "";
  const s = Math.round(1000 / mps);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function fmtNum(v: number | null | undefined, digits = 0): string {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return "";
  return Number(v).toFixed(digits);
}

export function num(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

const DAY = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const SHORT = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const MONTH = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

export const fmtDayLong = (iso: string) => DAY.format(new Date(`${iso}T00:00:00Z`));
export const fmtDayShort = (iso: string) => SHORT.format(new Date(`${iso}T00:00:00Z`));
export const fmtMonth = (iso: string) => MONTH.format(new Date(`${iso}T00:00:00Z`));

/** Monday of the week containing the date. */
export function mondayOf(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}
