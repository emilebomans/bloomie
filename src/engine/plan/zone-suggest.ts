// Suggest new zones once the rolling threshold estimate has held steady for
// 14 days and differs from the zones in use: LTHR by 3 bpm or more, or
// threshold pace by 3% or more. Steady means every day of the 14 has a
// good-quality estimate, within 2 bpm and 2% of each other. Never applied by
// itself: you accept or dismiss it.

export type Estimate = { date: string; quality: string; lthr: number | null; lt1Hr: number | null; lt2Mps: number | null };
export type Zones = { lthr: number; lt1Hr: number | null; thresholdPace: number | null };
export type ZoneSuggestion = { lthr: number; lt1Hr: number | null; thresholdPace: number | null; heldDays: number; changes: string[]; key: string };

const pace = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

export function zoneSuggestion(est: Estimate[], z: Zones | null, today: string, days = 14): ZoneSuggestion | null {
  if (!z) return null;
  const recent = est.filter((e) => e.date <= today).sort((a, b) => b.date.localeCompare(a.date)).slice(0, days);
  if (recent.length < days || recent.some((e) => e.quality !== "good" || !e.lthr || !e.lt2Mps)) return null;
  const first = new Date(`${recent[recent.length - 1].date}T00:00:00Z`).getTime();
  const last = new Date(`${recent[0].date}T00:00:00Z`).getTime();
  if ((last - first) / 86400000 > days + 2) return null; // gaps: not 14 days in a row
  const hrs = recent.map((e) => e.lthr!);
  const paces = recent.map((e) => 1000 / e.lt2Mps!);
  if (Math.max(...hrs) - Math.min(...hrs) > 2 || (Math.max(...paces) - Math.min(...paces)) / Math.min(...paces) > 0.02) return null;
  const lthr = Math.round(recent[0].lthr!);
  const p = Math.round(paces[0]);
  const changes: string[] = [];
  if (Math.abs(lthr - z.lthr) >= 3) changes.push(`LTHR ${z.lthr} → ${lthr} bpm`);
  if (z.thresholdPace && Math.abs(p - z.thresholdPace) / z.thresholdPace >= 0.03) changes.push(`threshold pace ${pace(z.thresholdPace)} → ${pace(p)}/km`);
  if (!changes.length) return null;
  const lt1 = recent[0].lt1Hr ? Math.round(recent[0].lt1Hr) : null;
  return { lthr, lt1Hr: lt1, thresholdPace: p, heldDays: recent.length, changes, key: `${lthr}:${p}` };
}
