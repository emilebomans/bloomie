// The facts about one activity, as short lines a language model can read
// (about 600 tokens at most), a plain template summary that needs no model,
// and the check that every number a model writes is one of the facts.
import { createHash } from "node:crypto";
import type { Split } from "../shared/intensity.ts";
import type { Decoupling } from "./decoupling.ts";
import type { GapResult } from "./gap.ts";
import type { IntervalSummary } from "./intervals.ts";
import type { LiftSummary } from "./strength.ts";
import type { WbalResult } from "./wbal.ts";

export type FactInput = {
  activity: {
    date: string;
    sportLabel: string;
    family: string;
    name: string | null;
    durationS: number | null;
    distanceM: number | null;
    avgSpeedMps: number | null;
    avgHr: number | null;
    maxHr: number | null;
    tss: number | null;
    climbM: number | null;
    avgPowerW: number | null;
  };
  planned?: { title: string; durationS: number | null; tss: number | null; compliance: string } | null;
  intervals?: IntervalSummary | null;
  decoupling?: Decoupling | null;
  gap?: GapResult | null;
  wbal?: WbalResult | null;
  split?: Split | null;
  log?: { feel: number | null; rpe: number | null } | null;
  strength?: { lifts: LiftSummary[]; volumeKg: number } | null;
  similar?: { date: string; durationS: number | null; avgSpeedMps: number | null; avgHr: number | null } | null;
  medals?: string[];
};

export const clock = (s: number) => {
  const t = Math.round(s);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = t % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
};
export const paceText = (mps: number) => clock(1000 / mps);
const r1 = (v: number) => Math.round(v * 10) / 10;
const FEEL = ["very weak", "weak", "normal", "strong", "very strong"];

export type FactSheet = { lines: string[]; text: string; hash: string };

export function buildFactSheet(f: FactInput): FactSheet {
  const a = f.activity;
  const run = a.family === "run";
  const L: string[] = [];
  L.push(`Sport: ${a.sportLabel}. Date: ${a.date}.`);
  if (a.durationS) L.push(`Duration: ${clock(a.durationS)} (${Math.round(a.durationS / 60)} min).`);
  if (a.distanceM) L.push(`Distance: ${r1(a.distanceM / 1000)} km.`);
  if (run && a.avgSpeedMps) L.push(`Average pace: ${paceText(a.avgSpeedMps)}/km.`);
  if (!run && a.avgSpeedMps && a.distanceM) L.push(`Average speed: ${r1(a.avgSpeedMps * 3.6)} km/h.`);
  if (f.gap && run && Math.abs(f.gap.gapSpeedMps - f.gap.avgSpeedMps) / f.gap.avgSpeedMps > 0.01) L.push(`Grade-adjusted pace: ${paceText(f.gap.gapSpeedMps)}/km.`);
  if (a.avgHr) L.push(`Heart rate: average ${Math.round(a.avgHr)} bpm${a.maxHr ? `, max ${Math.round(a.maxHr)} bpm` : ""}.`);
  if (a.avgPowerW) L.push(`Average power: ${Math.round(a.avgPowerW)} W.`);
  if (a.climbM && a.climbM >= 20) L.push(`Climb: ${Math.round(a.climbM)} m.`);
  if (a.tss) L.push(`Training load: ${Math.round(a.tss)} TSS.`);
  if (f.split) {
    const tot = f.split.easy + f.split.threshold + f.split.hard;
    if (tot > 0) L.push(`Time by HR band: easy ${Math.round(f.split.easy / 60)} min, threshold ${Math.round(f.split.threshold / 60)} min, hard ${Math.round(f.split.hard / 60)} min.`);
  }
  if (f.planned) L.push(`Planned: ${f.planned.title}${f.planned.durationS ? `, ${Math.round(f.planned.durationS / 60)} min` : ""}${f.planned.tss ? `, ${Math.round(f.planned.tss)} TSS` : ""}. Compliance: ${f.planned.compliance}.`);
  const iv = f.intervals;
  if (iv) {
    L.push(`Intervals: ${iv.headline}`);
    for (const r of iv.reps.slice(0, 12)) {
      const parts = [`rep ${r.n}: ${clock(r.seconds)}`];
      if (r.metres && run) parts.push(`${Math.round(r.metres)} m`);
      if (r.speedMps && run) parts.push(`${paceText(r.speedMps)}/km`);
      if (r.powerW) parts.push(`${Math.round(r.powerW)} W`);
      if (r.hrSettled ?? r.hr) parts.push(`${Math.round((r.hrSettled ?? r.hr)!)} bpm`);
      if (r.grade) parts.push(r.grade);
      L.push(`  ${parts.join(", ")}`);
    }
    if (iv.reps.length > 12) L.push(`  (${iv.reps.length - 12} more reps)`);
  }
  if (f.decoupling) L.push(`Aerobic decoupling: ${r1(f.decoupling.pct)}% (${f.decoupling.verdict}; under 5% is good).`);
  if (f.wbal && f.wbal.minFraction < 0.9) L.push(`Lowest anaerobic reserve (W′ balance): ${Math.round(f.wbal.minFraction * 100)}% of full.`);
  if (f.strength) {
    L.push(`Strength: ${f.strength.lifts.length} exercises, volume ${Math.round(f.strength.volumeKg)} kg.`);
    for (const l of f.strength.lifts.slice(0, 10)) L.push(`  ${l.exercise}: ${l.sets} sets, ${l.reps} reps${l.heaviest ? `, top ${r1(l.heaviest.kg)} kg × ${l.heaviest.reps}` : ""}`);
  }
  if (f.log?.rpe) L.push(`RPE: ${f.log.rpe} of 10.`);
  if (f.log?.feel) L.push(`Felt: ${FEEL[f.log.feel - 1]}.`);
  if (f.medals?.length) L.push(`Peak performances: ${f.medals.join("; ")}.`);
  if (f.similar) {
    const s = f.similar;
    const bits = [s.date];
    if (s.durationS) bits.push(`${Math.round(s.durationS / 60)} min`);
    if (s.avgSpeedMps && run) bits.push(`${paceText(s.avgSpeedMps)}/km`);
    if (s.avgHr) bits.push(`${Math.round(s.avgHr)} bpm`);
    L.push(`Last similar session: ${bits.join(", ")}.`);
  }
  const text = L.join("\n");
  return { lines: L, text, hash: createHash("sha1").update(text).digest("hex").slice(0, 16) };
}

/** Every number in a text; clock times (4:35, 1:02:10) count as seconds. */
export function numbersIn(text: string): number[] {
  const out: number[] = [];
  const rest = text.replace(/\b(\d{1,2}):(\d{2})(?::(\d{2}))?\b/g, (_, a: string, b: string, c?: string) => {
    out.push(c !== undefined ? Number(a) * 3600 + Number(b) * 60 + Number(c) : Number(a) * 60 + Number(b));
    return " ";
  });
  for (const m of rest.matchAll(/\d+(?:[.,]\d+)?/g)) out.push(Number(m[0].replace(",", ".")));
  return out;
}

/** Numbers in `output` that don't match any fact (rounding allowed). Small counts up to 2 always pass. */
export function inventedNumbers(output: string, facts: string): number[] {
  const known = numbersIn(facts);
  return numbersIn(output).filter((n) => {
    if (n <= 2) return false;
    return !known.some((f) => Math.abs(n - f) <= 0.5 || (Math.abs(f) >= 100 && Math.abs(n - f) / Math.abs(f) <= 0.01));
  });
}

export type Summary = { title: string; summary: string; note: string };

/** A plain summary from the facts, used when no model is available or a model's text fails the number check. */
export function templateSummary(f: FactInput): Summary {
  const a = f.activity;
  const run = a.family === "run";
  const min = a.durationS ? Math.round(a.durationS / 60) : null;
  const km = a.distanceM ? `${r1(a.distanceM / 1000)} km` : null;
  const iv = f.intervals;
  const notes: string[] = [];

  if (f.strength) {
    const s = f.strength;
    if (!s.lifts.length) return { title: `Strength ${min ?? ""} min`.trim(), summary: `A ${min ?? ""} min strength session with no sets logged.`.replace("  ", " "), note: "Add the sets you did so progress per lift can be tracked." };
    const top = [...s.lifts].sort((x, y) => y.volumeKg - x.volumeKg)[0];
    return {
      title: `Strength: ${s.lifts.length} exercises`,
      summary: `${s.lifts.length} exercises, ${s.lifts.reduce((p, l) => p + l.sets, 0)} sets${s.volumeKg ? ` and ${Math.round(s.volumeKg)} kg of volume` : ""}.${top?.heaviest ? ` Heaviest: ${top.exercise} at ${r1(top.heaviest.kg)} kg × ${top.heaviest.reps}.` : ""}`,
      note: f.log?.rpe ? `RPE ${f.log.rpe} of 10.` : "Rate how hard it was (RPE) so it counts toward your load.",
    };
  }

  let title: string;
  let first: string;
  if (iv && iv.reps.length >= 2) {
    const secs = iv.reps.map((r) => r.seconds).sort((x, y) => x - y)[Math.floor(iv.reps.length / 2)];
    const lens = iv.reps.map((r) => r.metres ?? 0);
    const evenTime = Math.max(...iv.reps.map((r) => r.seconds)) - Math.min(...iv.reps.map((r) => r.seconds)) <= 3;
    const roundKm = run && !evenTime && lens.every((m) => m > 0 && Math.abs(m - Math.round(m / 100) * 100) < 25 && Math.abs(m - lens[0]) < 25);
    const len = roundKm ? (lens[0] >= 1000 ? `${r1(lens[0] / 1000)} km` : `${Math.round(lens[0] / 100) * 100} m`) : secs >= 60 ? `${Math.round(secs / 60)} min` : `${Math.round(secs)} s`;
    const sp = iv.reps.map((r) => r.speedMps).filter((v): v is number => v !== null);
    const avgRep = sp.length ? sp.reduce((p, c) => p + c, 0) / sp.length : null;
    const hrs = iv.reps.map((r) => r.hrSettled ?? r.hr).filter((v): v is number => v !== null);
    const hr = hrs.length ? Math.round(hrs.reduce((p, c) => p + c, 0) / hrs.length) : null;
    title = `${iv.reps.length} × ${len}${run && avgRep ? ` at ${paceText(avgRep)}/km` : ""}`;
    first = `${iv.reps.length} reps of about ${len}${run && avgRep ? ` averaging ${paceText(avgRep)}/km` : ""}${hr ? ` at ${hr} bpm` : ""}, in ${min} min${km ? ` and ${km}` : ""} overall.`;
  } else if (iv && iv.reps.length === 1 && iv.reps[0].seconds >= 480) {
    const r = iv.reps[0];
    title = `${Math.round(r.seconds / 60)} min block${run && r.speedMps ? ` at ${paceText(r.speedMps)}/km` : ""}`;
    first = `One ${Math.round(r.seconds / 60)} min block${run && r.speedMps ? ` at ${paceText(r.speedMps)}/km` : ""}${r.hrSettled ? ` and ${Math.round(r.hrSettled)} bpm` : ""}, ${min} min in all.`;
  } else {
    const long = run && (a.durationS ?? 0) >= 75 * 60;
    const kind = run ? (long ? "Long run" : "Run") : a.sportLabel;
    title = `${kind} ${a.durationS ? (a.durationS >= 3600 ? clock(a.durationS).replace(/:\d{2}$/, "") : `${min} min`) : ""}${km ? `, ${km}` : ""}`.trim();
    first = `${min} min${km ? ` and ${km}` : ""}${run && a.avgSpeedMps ? ` at ${paceText(a.avgSpeedMps)}/km` : ""}${a.avgHr ? `, averaging ${Math.round(a.avgHr)} bpm` : ""}.`;
  }

  let second = "";
  if (iv?.planned) second = iv.headline;
  else if (f.decoupling) second = f.decoupling.pct < 5 ? `Heart rate held steady against pace (decoupling ${r1(f.decoupling.pct)}%).` : `Heart rate drifted up against pace (decoupling ${r1(f.decoupling.pct)}%).`;
  else if (f.split) {
    const tot = f.split.easy + f.split.threshold + f.split.hard;
    if (tot > 0) {
      const easy = Math.round((f.split.easy / tot) * 100);
      second = easy >= 80 ? `${easy}% of the time was in the easy band.` : `${100 - easy}% of the time was above the easy band.`;
    }
  } else if (iv) second = iv.headline;

  if (iv?.hrRise !== null && iv?.hrRise !== undefined && iv.hrRise >= 5) notes.push(`HR rose ${Math.round(iv.hrRise)} bpm from the first rep to the last.`);
  if (iv && iv.missed > 0) notes.push(`${iv.missed} ${iv.missed === 1 ? "rep" : "reps"} missed the target.`);
  if (f.decoupling && f.decoupling.pct >= 5) notes.push("Drift over 5% often means the pace was a little high for the day, heat, or low fuel.");
  if (f.wbal && f.wbal.minFraction < 0.25) notes.push(`You went deep into your reserve (down to ${Math.round(f.wbal.minFraction * 100)}%).`);
  if (f.medals?.length) notes.push(`New peak: ${f.medals[0]}.`);
  if (f.log?.rpe) notes.push(`RPE ${f.log.rpe} of 10.`);

  return { title, summary: [first, second].filter(Boolean).join(" "), note: notes[0] ?? "" };
}
