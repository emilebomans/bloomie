// The morning brief's facts: short lines the model may use and nothing else.
// Every number it writes is checked against them, as for activity summaries.
import type { AthleteState, StateSession } from "../state/state.ts";

export type BriefInput = {
  state: AthleteState;
  weekday: string;
  yesterday: { name: string; minutes: number; tss: number | null }[];
  heatNote: string | null;
  fuel: { kind: string; carbsG: number; proteinG: number } | null;
  /** Something new worth raising today, already worded by the rules. */
  news: string | null;
};

export function briefFacts(x: BriefInput): string {
  const s = x.state;
  const L: string[] = [`Day: ${x.weekday}.`];
  L.push(`Readiness: ${s.score.score} of 100 (${s.score.color}). ${s.score.summary}`);
  for (const p of s.score.parts.slice(0, 4)) L.push(`  ${p.label}: ${p.detail}`);
  const h = s.readiness.hrv;
  if (h.value !== null) L.push(`HRV last night: ${Math.round(h.value)} ms, ${h.status === "unknown" ? "no normal band yet" : `${h.status} your normal band${h.bandLow !== null && h.bandHigh !== null ? ` of ${Math.round(h.bandLow)} to ${Math.round(h.bandHigh)} ms` : ""}`}.`);
  if (s.readiness.sleepH !== null) L.push(`Sleep: ${Math.round(s.readiness.sleepH * 10) / 10} hours.`);
  if (s.load) L.push(`Fitness ${Math.round(s.load.ctl)}, fatigue ${Math.round(s.load.atl)}, form ${Math.round(s.load.tsb)}.`);
  const list = (xs: StateSession[]) => xs.filter((p) => p.status !== "skipped").map((p) => `${p.title}${p.seconds ? `, ${Math.round(p.seconds / 60)} min` : ""}${p.status === "done" ? " (done)" : ""}`).join("; ");
  L.push(`Planned today: ${list(s.plan.today) || "nothing"}.`);
  L.push(`Planned tomorrow: ${list(s.plan.tomorrow) || "nothing"}.`);
  L.push(`Yesterday: ${x.yesterday.length ? x.yesterday.map((a) => `${a.name}, ${a.minutes} min${a.tss ? `, load ${Math.round(a.tss)}` : ""}`).join("; ") : "no training"}.`);
  if (x.heatNote) L.push(`Weather: ${x.heatNote}`);
  if (x.fuel) L.push(`Food today: a ${x.fuel.kind} day, about ${x.fuel.carbsG} g carbs and ${x.fuel.proteinG} g protein.`);
  if (s.nextRace) L.push(`Next race: ${s.nextRace.name} in ${s.nextRace.daysTo} days.`);
  if (x.news) L.push(`New today: ${x.news}`);
  return L.join("\n");
}
