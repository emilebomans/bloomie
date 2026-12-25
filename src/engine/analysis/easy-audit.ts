// "Are my easy runs easy?" For each steady run of the last 90 days: was heart
// rate over the easy ceiling (LT1), was the pace faster than your present
// fitness allows for easy running, and can the heart rate be trusted? Two
// independent witnesses, so a bad sensor alone can't call a run too hard.
import { LOCK_SUSPECT, type HrSensor } from "./hr-check.ts";

export type AuditRun = { id: number; date: string; name: string | null; minutes: number; hr: number; speedMps: number | null; sensor: HrSensor; lockShare: number | null; overShare: number | null };
export type RunVerdict = "easy" | "too_hard" | "hr_only" | "pace_only" | "suspect";
export type EasyAudit = {
  runs: (AuditRun & { verdict: RunVerdict })[];
  counts: Record<RunVerdict, number>;
  lt1: number;
  easyPaceS: number;
  paceFrom: "estimate" | "zones";
  avgHr: number;
  avgPaceS: number | null;
  strapRuns: number;
  verdict: "mostly_easy" | "too_hard" | "check_sensor" | "mixed" | "not_enough";
  headline: string;
  detail: string;
  action: string;
};

export const VERDICT_LABEL: Record<RunVerdict, string> = { easy: "Easy", too_hard: "Too hard", hr_only: "Heart rate high, pace easy", pace_only: "Fast, heart rate fine", suspect: "Heart rate not trusted" };
const MIN_RUNS = 4;
/** A few beats or seconds over is noise. */
const HR_SLACK = 2;
const PACE_SLACK = 5;
export const paceStr = (s: number) => `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, "0")}/km`;

export function easyAudit(runs: AuditRun[], lt1: number, easyPaceS: number, paceFrom: "estimate" | "zones"): EasyAudit {
  const judged = runs
    .map((r) => {
      const suspect = r.sensor !== "strap" && r.lockShare !== null && r.lockShare >= LOCK_SUSPECT;
      const high = r.hr > lt1 + HR_SLACK;
      const fast = r.speedMps ? 1000 / r.speedMps < easyPaceS - PACE_SLACK : null;
      // Without a pace (treadmill, no GPS), heart rate decides alone.
      const verdict: RunVerdict = suspect ? "suspect" : high && fast !== false ? "too_hard" : high ? "hr_only" : fast ? "pace_only" : "easy";
      return { ...r, verdict };
    })
    .sort((a, b) => b.date.localeCompare(a.date));
  const counts: Record<RunVerdict, number> = { easy: 0, too_hard: 0, hr_only: 0, pace_only: 0, suspect: 0 };
  for (const r of judged) counts[r.verdict]++;
  const n = judged.length;
  const mins = judged.reduce((s, r) => s + r.minutes, 0);
  const avgHr = n ? Math.round(judged.reduce((s, r) => s + r.hr * r.minutes, 0) / mins) : 0;
  const paced = judged.filter((r) => r.speedMps);
  const avgPaceS = paced.length ? Math.round(paced.reduce((s, r) => s + 1000 / r.speedMps!, 0) / paced.length) : null;
  const strapRuns = judged.filter((r) => r.sensor === "strap").length;
  const base = { runs: judged, counts, lt1, easyPaceS: Math.round(easyPaceS), paceFrom, avgHr, avgPaceS, strapRuns };

  if (n < MIN_RUNS) return { ...base, verdict: "not_enough", headline: `Only ${n} steady run${n === 1 ? "" : "s"} to judge`, detail: `The audit needs ${MIN_RUNS} or more in 90 days.`, action: "Come back after a few more easy runs." };

  const facts = `${n} steady runs averaged ${avgHr} bpm${avgPaceS ? ` at ${paceStr(avgPaceS)}` : ""}. Your easy ceiling is ${lt1} bpm, about ${paceStr(easyPaceS)} ${paceFrom === "estimate" ? "at your present fitness" : "going by your zones"}.`;
  const cap = `Hold the next 3 easy runs under ${lt1} bpm, starting around ${paceStr(easyPaceS + 15)}. Walk the hills if needed.`;
  const strapNote = strapRuns ? "" : " Do one of them with a chest strap: no run here shows one.";
  const share = (v: RunVerdict) => counts[v] / n;

  if (share("suspect") >= 0.4) return { ...base, verdict: "check_sensor", headline: "Check the sensor before you slow down", detail: `${facts} In ${counts.suspect} of them heart rate sat on your step rate for much of the run, as a wrist sensor does when it counts steps.`, action: "Wear a chest strap for the next 3 easy runs, or move the watch higher and tighter. Until then, judge easy runs by breath: you should be able to talk in full sentences." };
  if (share("too_hard") >= 0.5) return { ...base, verdict: "too_hard", headline: `${counts.too_hard} of ${n} easy runs were too hard`, detail: `${facts} In those, heart rate and pace agree, so the sensor alone doesn't explain it.`, action: cap + strapNote };
  if (share("hr_only") >= 0.4) return { ...base, verdict: "check_sensor", headline: "Heart rate is high for your pace", detail: `${facts} In ${counts.hr_only} runs heart rate was over the ceiling although the pace was easy. That can be the sensor, heat, poor sleep, or a ceiling set too low.`, action: `Do 3 easy runs with a chest strap.${" "}If heart rate is still high, run slower: under ${lt1} bpm.` };
  if (share("easy") >= 0.7) return { ...base, verdict: "mostly_easy", headline: `${counts.easy} of ${n} easy runs were easy`, detail: facts, action: "Keep it up." };
  return { ...base, verdict: "mixed", headline: `${counts.easy} of ${n} easy runs were really easy`, detail: `${facts} ${counts.too_hard} were too hard, ${counts.hr_only} had a high heart rate only${counts.suspect ? `, ${counts.suspect} had a reading that can't be trusted` : ""}.`, action: cap + strapNote };
}
