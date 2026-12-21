// The coach speaks first: at most one note on Today, picked from what's new,
// and a weekly note on Sundays. Template-written, so they cost nothing and
// never invent a number.

export type NoteCandidate = { key: string; priority: number; text: string; link?: string };

/** The highest-priority candidate not shown in the last 7 days (by key). */
export function pickNote(cands: NoteCandidate[], shownRecently: Set<string>): NoteCandidate | null {
  return [...cands].filter((c) => !shownRecently.has(c.key)).sort((a, b) => b.priority - a.priority)[0] ?? null;
}

/** Easy runs above LT1: two or more of the last 7 days' easy runs averaged over LT1, more than the 7 days before. */
export function easyDriftNote(runs: { date: string; avgHr: number | null; easy: boolean }[], lt1: number, today: string): NoteCandidate | null {
  const daysAgo = (d: string) => Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${d}T00:00:00Z`)) / 86400000);
  const easy = runs.filter((r) => r.easy && r.avgHr !== null);
  const now = easy.filter((r) => daysAgo(r.date) < 7);
  const before = easy.filter((r) => daysAgo(r.date) >= 7 && daysAgo(r.date) < 14);
  const over = now.filter((r) => r.avgHr! > lt1);
  if (over.length < 2 || over.length / now.length < 0.5) return null;
  const again = before.some((r) => r.avgHr! > lt1);
  const avg = Math.round(over.reduce((a, r) => a + r.avgHr!, 0) / over.length);
  return {
    key: `easy-drift:${today.slice(0, 7)}`,
    priority: 6,
    text: `Your easy runs are drifting above LT1${again ? " again" : ""}: ${over.length} of ${now.length} this week averaged ${avg} bpm against an easy ceiling of ${lt1}. Slow down until HR stays under ${lt1}, even if it means walking hills. If that's a wrist reading, a chest strap would tell.`,
    link: "/plan/insights",
  };
}

export type WeeklyInput = {
  weekStart: string;
  done: number;
  planned: number;
  runHours: number;
  replanLines: string[];
  levelChanges: string[];
  newFacts: string[];
  nextKey: string[];
};

export function weeklyNote(w: WeeklyInput): string {
  const parts: string[] = [];
  parts.push(`This week: ${w.done} of ${w.planned} planned sessions done, ${w.runHours.toFixed(1)} h of running.`);
  if (w.levelChanges.length) parts.push(`Levels: ${w.levelChanges.join("; ")}.`);
  if (w.newFacts.length) parts.push(`Learned: ${w.newFacts.join("; ")} (confirm or delete in Settings).`);
  parts.push(w.replanLines.length ? `Next week was re-planned with ${w.replanLines.length} change${w.replanLines.length === 1 ? "" : "s"}; the reasons are on Today.` : "Next week needed no changes.");
  if (w.nextKey.length) parts.push(`Key sessions next week: ${w.nextKey.join(", ")}.`);
  return parts.join(" ");
}
