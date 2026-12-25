// The gap checks. Each compares your data with a target from
// docs/insights-research.md and returns:
//   - an area status (gap, on target, or not enough data),
//   - insight cards for the gaps it finds,
//   - its measures, always, so an outcome can be checked after a gap closes.
// Pure functions of the context, so the engine can run them "as of" any day.
import { addDays, daysBetween } from "../metrics/dates.ts";
import { readinessFor, type HealthDay } from "../metrics/readiness.ts";
import { intensitySplit } from "../shared/intensity.ts";
import { sportFamily } from "../shared/sports.ts";
import type { Act, AreaStatus, CheckOutput, Ctx, Day, Insight, Measure, Severity } from "./types.ts";

// ---------- small helpers ----------

export const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
export function sd(xs: number[]): number | null {
  const m = mean(xs);
  if (m === null || xs.length < 2) return null;
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1));
}
export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
const nums = (xs: (number | null | undefined)[]) => xs.filter((v): v is number => v !== null && v !== undefined && Number.isFinite(v));
const r1 = (x: number) => Math.round(x * 10) / 10;

const SHORT = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
export const dayLabel = (iso: string) => SHORT.format(new Date(`${iso}T00:00:00Z`));

/** Clock time from minutes after midnight, "23:15". */
export function clock(min: number): string {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}
export const hours = (h: number) => `${Math.floor(h)} h ${String(Math.round((h % 1) * 60)).padStart(2, "0")}`;
const paceText = (sPerKm: number) => `${Math.floor(sPerKm / 60)}:${String(Math.round(sPerKm % 60)).padStart(2, "0")}`;

/** Days in (today - n, today], oldest first. */
function lastDays(ctx: Ctx, n: number, offset = 0): Day[] {
  const to = addDays(ctx.today, -offset);
  const from = addDays(to, -n + 1);
  return ctx.days.filter((d) => d.date >= from && d.date <= to);
}
function lastActs(ctx: Ctx, n: number): Act[] {
  const from = addDays(ctx.today, -n + 1);
  return ctx.acts.filter((a) => a.date >= from && a.date <= ctx.today);
}
const isRun = (a: Act) => sportFamily(a.sport) === "run";
const isStrength = (a: Act) => sportFamily(a.sport) === "strength";

/** Minutes after midnight on the local clock, from a Garmin local epoch. */
const clockMin = (localMs: number) => (((localMs / 60000) % 1440) + 1440) % 1440;
/** Mid-sleep as minutes after noon, so a night is one continuous number across midnight. */
export const midSleep = (d: Day) => (d.sleepStart !== null && d.sleepEnd !== null ? (clockMin((d.sleepStart + d.sleepEnd) / 2) - 720 + 1440) % 1440 : null);
const isWeekend = (iso: string) => {
  const dow = new Date(`${iso}T00:00:00Z`).getUTCDay();
  return dow === 0 || dow === 6; // woke on Sat or Sun: Friday and Saturday nights
};

function series(ctx: Ctx, n: number, pick: (d: Day) => number | null) {
  const by = new Map(ctx.days.map((d) => [d.date, d]));
  const labels: string[] = [];
  const values: (number | null)[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const date = addDays(ctx.today, -i);
    labels.push(dayLabel(date));
    const d = by.get(date);
    values.push(d ? pick(d) : null);
  }
  return { labels, values };
}

const health = (ctx: Ctx): HealthDay[] => ctx.days.map((d) => ({ date: d.date, hrvMs: d.hrv, restingHr: d.rhr, sleepH: d.sleepH }));

function runSplit(ctx: Ctx, runs: Act[]) {
  const by = new Map<number, typeof ctx.laps>();
  for (const l of ctx.laps) {
    const arr = by.get(l.activityId);
    if (arr) arr.push(l);
    else by.set(l.activityId, [l]);
  }
  return runs.map((a) => {
    const laps = by.get(a.id);
    const rows = laps?.length ? laps.map((l) => ({ duration_s: l.durationS, avg_hr: l.avgHr })) : [{ duration_s: a.durationS, avg_hr: a.avgHr }];
    const split = intensitySplit(rows, ctx.zones.lthr, ctx.zones.lt1);
    const anyHard = rows.some((r) => r.avg_hr !== null && r.avg_hr > ctx.zones.lthr);
    return { act: a, split, anyHard };
  });
}

function loadSeries(ctx: Ctx, n: number) {
  const by = new Map(ctx.load.map((l) => [l.date, l]));
  const out: { date: string; tss: number; ctl: number | null; has: boolean }[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const date = addDays(ctx.today, -i);
    const l = by.get(date);
    out.push({ date, tss: l ? l.tss : 0, ctl: l ? l.ctl : null, has: !!l });
  }
  return out;
}

/** Acute:chronic ratio of daily TSS (7-day mean over 28-day mean). */
export function acwr(ctx: Ctx): number | null {
  const s = loadSeries(ctx, 28);
  if (s.filter((x) => x.has).length < 21) return null;
  const m28 = mean(s.map((x) => x.tss)) as number;
  const m7 = mean(s.slice(-7).map((x) => x.tss)) as number;
  return m28 > 5 ? m7 / m28 : null;
}

type Part = { area: AreaStatus; insights: Insight[]; measures: Measure[] };
const part = (area: AreaStatus["area"], status: AreaStatus["status"], note: string, insights: Insight[] = [], measures: Measure[] = []): Part => ({
  area: { area, status, note },
  insights,
  measures,
});

// ---------- Sleep ----------

export function checkSleep(ctx: Ctx): Part {
  const nights = lastDays(ctx, 21).filter((d) => d.sleepH !== null);
  const durM: Measure = { key: "sleep.duration", label: "Sleep, 21-night mean", value: null, fmt: "h", better: "higher", minChange: 0.25 };
  const regM: Measure = { key: "sleep.regularity", label: "Mid-sleep spread (SD)", value: null, fmt: "min", better: "lower", minChange: 15 };
  if (nights.length < 10) return part("sleep", "nodata", `Sleep on ${nights.length} of the last 21 nights; needs 10.`, [], [durM, regM]);

  const insights: Insight[] = [];
  const avg = mean(nights.map((d) => d.sleepH as number)) as number;
  durM.value = r1(avg * 100) / 100;
  const short = nights.filter((d) => (d.sleepH as number) < 6).length;
  const wakes = nums(nights.map((d) => (d.sleepEnd === null ? null : clockMin(d.sleepEnd))));
  const wake = median(wakes);
  const bed = wake === null ? null : wake - 465;

  // Your own HRV after longer against shorter nights, 90 days.
  const paired = lastDays(ctx, 90).filter((d) => d.sleepH !== null && d.hrv !== null);
  const longN = paired.filter((d) => (d.sleepH as number) >= 7).map((d) => d.hrv as number);
  const shortN = paired.filter((d) => (d.sleepH as number) < 7).map((d) => d.hrv as number);
  const personal =
    longN.length >= 8 && shortN.length >= 8
      ? ` Over 90 days your HRV averaged ${Math.round(mean(longN) as number)} ms after nights of 7 h or more and ${Math.round(mean(shortN) as number)} ms after shorter ones.`
      : "";

  if (avg < 7) {
    const sev: Severity = avg < 6 ? 3 : 2;
    const bedText = bed !== null ? clock(bed) : null;
    insights.push({
      key: "sleep.duration",
      area: "sleep",
      severity: sev,
      title: `Averaging ${hours(avg)} of sleep over 3 weeks`,
      finding: `${short} of the last ${nights.length} nights were under 6 h.${personal}`,
      target: "7 h or more; athletes often need 8 or more",
      why: "Adults need 7 h or more, and under 6 h a night went with about 4 times the odds of catching a cold.",
      sources: ["watson2015", "walsh2021", "prather2015"],
      action: bedText && wake !== null
        ? `Lights out by ${bedText} for the next 2 weeks. Your median wake time is ${clock(wake)}, and 7 h 45 in bed leaves time to fall asleep.`
        : "Go to bed 30 minutes earlier for the next 2 weeks.",
      constraints: [
        { key: "work_days", label: "Can't sleep more on work days", action: `Bank sleep where you can: lights out by ${bedText ? clock((bed as number) - 30) : "30 min earlier"} on Friday and Saturday, and a 20-minute nap before 15:00 on days off.` },
        { key: "late_evenings", label: "Evenings run late", action: `Keep the wake time at ${wake !== null ? clock(wake) : "the same time"} every day, even after late nights, and no screens in the last 30 minutes before bed.` },
        { key: "wake_early", label: "I wake early and can't fall back asleep", action: "For 2 weeks: caffeine only before 14:00 and no alcohol on weeknights, then check again. If it lasts, raise it with a doctor." },
      ],
      chart: { kind: "bars", fmt: "h", ...series(ctx, 21, (d) => d.sleepH), ref: { value: 7, label: "7 h" } },
    });
  }

  // Regularity
  const mids = nights.map((d) => ({ date: d.date, m: midSleep(d) })).filter((x): x is { date: string; m: number } => x.m !== null);
  let regNote = "";
  if (mids.length >= 10) {
    const spread = sd(mids.map((x) => x.m)) as number;
    regM.value = Math.round(spread);
    const we = mean(mids.filter((x) => isWeekend(x.date)).map((x) => x.m));
    const wd = mean(mids.filter((x) => !isWeekend(x.date)).map((x) => x.m));
    const jetlag = we !== null && wd !== null ? we - wd : null;
    regNote = `, mid-sleep spread ${Math.round(spread)} min`;
    const worst = Math.max(spread, jetlag ?? 0);
    if (worst > 60) {
      insights.push({
        key: "sleep.regularity",
        area: "sleep",
        severity: worst > 90 ? 2 : 1,
        title: jetlag !== null && jetlag > 60 && jetlag >= spread ? `Weekend sleep runs ${Math.round(jetlag)} min later than weekdays` : `Sleep timing varies by ${Math.round(spread)} min night to night`,
        finding: `Mid-sleep (halfway through the night) has a spread of ${Math.round(spread)} min over ${mids.length} nights${jetlag !== null ? `, and is ${Math.round(jetlag)} min later on weekends` : ""}.`,
        target: "Mid-sleep within about an hour, every day of the week",
        why: "Regular sleep timing predicted mortality more strongly than sleep duration in 60,000 adults.",
        sources: ["windred2024", "roenneberg2012"],
        action: `Pick one wake time for all 7 days, within 30 minutes, for 2 weeks${wake !== null ? ` (your median is ${clock(wake)})` : ""}.`,
        constraints: [
          { key: "weekend", label: "I sleep in on weekends on purpose", action: "Keep the weekend lie-in to 1 hour at most, and go to bed earlier on Sunday so Monday is not a jet-lag day." },
          { key: "shifts", label: "My schedule changes week to week", action: "Fix the wake time on the days you can, and keep the same pre-bed routine on every night." },
        ],
        chart: { kind: "line", fmt: "clock", ...series(ctx, 21, midSleep) },
      });
    }
  }

  return part("sleep", insights.length ? "gap" : "ok", `${hours(avg)} a night over ${nights.length} nights${regNote}.`, insights, [durM, regM]);
}

// ---------- Recovery ----------

export function checkRecovery(ctx: Ctx): Part {
  const hist = health(ctx);
  const today = readinessFor(ctx.today, hist);
  const hrvM: Measure = { key: "recovery.hrv", label: "HRV, 7-day mean", value: today.hrv.mean7, fmt: "int", better: "higher", minChange: 2 };
  const rhrM: Measure = { key: "recovery.rhr", label: "Resting HR, 7-day mean", value: null, fmt: "dec1", better: "lower", minChange: 2 };
  const insights: Insight[] = [];
  const notes: string[] = [];

  if (today.hrv.bandLow !== null && today.hrv.bandHigh !== null && today.hrv.mean7 !== null) {
    let below = 0;
    let nights = 0;
    for (let i = 0; i < 7; i++) {
      const r = readinessFor(addDays(ctx.today, -i), hist);
      if (r.hrv.status === "unknown") continue;
      nights++;
      if (r.hrv.status === "below") below++;
    }
    const meanBelow = today.hrv.mean7 < today.hrv.bandLow;
    notes.push(`HRV ${Math.round(today.hrv.mean7)} ms (normal ${Math.round(today.hrv.bandLow)} to ${Math.round(today.hrv.bandHigh)})`);
    if (below >= 3 || meanBelow) {
      insights.push({
        key: "recovery.hrv",
        area: "recovery",
        severity: meanBelow && below >= 5 ? 3 : 2,
        title: `HRV under your normal band ${below} of the last ${nights} nights`,
        finding: `The 7-day mean is ${Math.round(today.hrv.mean7)} ms against a normal band of ${Math.round(today.hrv.bandLow)} to ${Math.round(today.hrv.bandHigh)} ms (60-day mean ± 1 SD).`,
        target: "7-day mean inside your 60-day band",
        why: "A 7-day HRV mean below your own normal band is the most reliable sign that recovery is falling behind training and life load.",
        sources: ["plews2013", "javaloyes2019"],
        action: `Keep the next 2 days easy (under ${ctx.zones.lt1} bpm) and hold any threshold session until the 7-day mean is back above ${Math.round(today.hrv.bandLow)} ms.`,
        constraints: [
          { key: "hard_block", label: "I'm in a planned hard block", action: "Keep the block, but drop one optional session this week, add 30 minutes of sleep, and look again in 3 days." },
          { key: "ill_travel", label: "I was travelling or ill", action: "No change needed for travel. If ill, stay easy until 2 days after symptoms clear." },
        ],
        chart: { kind: "line", fmt: "int", ...series(ctx, 28, (d) => d.hrv), band: [today.hrv.bandLow, today.hrv.bandHigh] },
      });
    }
  }

  const rhr7 = nums(lastDays(ctx, 7).map((d) => d.rhr));
  const rhrBase = nums(lastDays(ctx, 53, 7).map((d) => d.rhr));
  if (rhr7.length >= 4 && rhrBase.length >= 14) {
    const now = mean(rhr7) as number;
    const base = mean(rhrBase) as number;
    const delta = now - base;
    rhrM.value = r1(now);
    notes.push(`resting HR ${r1(now)} bpm (${delta >= 0 ? "+" : ""}${r1(delta)})`);
    if (delta >= 3) {
      insights.push({
        key: "recovery.rhr",
        area: "recovery",
        severity: delta >= 5 ? 2 : 1,
        title: `Resting HR up ${r1(delta)} bpm on your baseline`,
        finding: `7-day mean ${r1(now)} bpm against ${r1(base)} bpm over the 53 days before.`,
        target: "Within about 3 bpm of your baseline",
        why: "A sustained rise in resting HR goes with accumulated fatigue or an oncoming illness.",
        sources: ["buchheit2014"],
        action: "Take an extra easy day this week, and watch for a sore throat or poor sleep before the next hard session.",
        constraints: [{ key: "heat_alcohol", label: "Heat, alcohol or late meals explain it", action: "Check it again after 3 normal nights before changing training." }],
        chart: { kind: "line", fmt: "int", ...series(ctx, 28, (d) => d.rhr), ref: { value: Math.round(base), label: "baseline" } },
      });
    }
  }

  if (!notes.length) return part("recovery", "nodata", "Needs 14 nights of HRV and resting HR.", [], [hrvM, rhrM]);
  return part("recovery", insights.length ? "gap" : "ok", `${notes.join(", ")}.`, insights, [hrvM, rhrM]);
}

// ---------- Intensity ----------

export function checkIntensity(ctx: Ctx): Part {
  const runs = lastActs(ctx, 28).filter(isRun);
  const m: Measure = { key: "intensity.easy", label: "Easy share of run time", value: null, fmt: "pct", better: "higher", minChange: 5 };
  if (runs.length < 3) return part("intensity", "nodata", `${runs.length} runs in the last 4 weeks; needs 3.`, [], [m]);
  const rows = runSplit(ctx, runs);
  const tot = rows.reduce((a, r) => ({ easy: a.easy + r.split.easy, all: a.all + r.split.easy + r.split.threshold + r.split.hard }), { easy: 0, all: 0 });
  if (tot.all <= 0) return part("intensity", "nodata", "No heart rate on recent runs.", [], [m]);
  const share = Math.round((tot.easy / tot.all) * 100);
  m.value = share;
  const easyRuns = rows.filter((r) => !r.anyHard && r.act.avgHr !== null);
  const medHr = median(easyRuns.map((r) => r.act.avgHr as number));
  const lt1 = ctx.zones.lt1;
  const hrNote = medHr !== null ? ` Runs with no lap above threshold averaged ${Math.round(medHr)} bpm, ${Math.round((medHr / ctx.zones.lthr) * 100)}% of threshold HR; your easy ceiling (LT1) is ${lt1} bpm.` : "";

  const insights: Insight[] = [];
  const sev: Severity | null = share < 70 ? 2 : medHr !== null && medHr > lt1 + 3 ? 1 : null;
  if (sev) {
    insights.push({
      key: "intensity.easy",
      area: "intensity",
      severity: sev,
      title: share < 70 ? `Only ${share}% of run time was easy in the last 4 weeks` : `Easy runs average ${Math.round(medHr as number)} bpm, above your ${lt1} bpm ceiling`,
      finding: `${runs.length} runs, ${share}% of the time under ${lt1} bpm.${hrNote}`,
      target: "About 75 to 80% of time easy, under LT1",
      why: "Well-trained endurance athletes do about 80% of their training easy, and the Norwegian model keeps easy days clearly under LT1 so threshold work can be done often.",
      sources: ["seiler2010", "casado2023"],
      action: `Cap your next easy runs at ${lt1} bpm. Slow down or walk the hills to stay under it.`,
      constraints: [
        { key: "wrist_hr", label: "HR is from a wrist sensor", action: `Wear a chest strap for the next 2 weeks to check: wrist sensors often read high while running. Keep the ${lt1} bpm cap meanwhile.` },
        { key: "feels_slow", label: "Pace under the cap feels too slow", action: "Run by HR for 4 weeks anyway and watch HR at 12 km/h on the threshold tracker: pace at the same HR comes up as the base builds." },
        { key: "quality", label: "Those runs were meant as quality sessions", action: `Fine if it is 2 a week at most. Make every other run easy, under ${lt1} bpm.` },
      ],
      chart: { kind: "line", fmt: "int", labels: runs.map((a) => dayLabel(a.date)), values: runs.map((a) => a.avgHr), ref: { value: lt1, label: `LT1 ${lt1}` } },
    });
  }
  return part("intensity", insights.length ? "gap" : "ok", `${share}% of run time easy over ${runs.length} runs.`, insights, [m]);
}

// ---------- Load ----------

export function checkLoad(ctx: Ctx): Part {
  const spikeM: Measure = { key: "load.spike", label: "Acute:chronic load", value: null, fmt: "dec2", better: "lower", minChange: 0.1 };
  const monoM: Measure = { key: "load.monotony", label: "Monotony, 7 days", value: null, fmt: "dec1", better: "lower", minChange: 0.3 };
  const s = loadSeries(ctx, 35);
  if (s.slice(-28).filter((x) => x.has).length < 21) return part("load", "nodata", "Needs 3 weeks of daily load.", [], [spikeM, monoM]);
  const ratio = acwr(ctx);
  spikeM.value = ratio === null ? null : Math.round(ratio * 100) / 100;
  const ctlNow = s[s.length - 1].ctl;
  const ctlWeek = s[s.length - 8].ctl;
  const ramp = ctlNow !== null && ctlWeek !== null ? ctlNow - ctlWeek : null;
  const runKm = (from: number, to: number) =>
    ctx.acts.filter((a) => isRun(a) && a.date > addDays(ctx.today, -from) && a.date <= addDays(ctx.today, -to)).reduce((acc, a) => acc + a.distanceM / 1000, 0);
  const km7 = runKm(7, 0);
  const kmPrev = runKm(35, 7) / 4;

  const reasons: string[] = [];
  if (ratio !== null && ratio > 1.5) reasons.push(`the last 7 days carried ${ratio.toFixed(1)} times your 4-week average load`);
  if (ramp !== null && ramp > 7) reasons.push(`fitness (CTL) rose ${r1(ramp)} in 7 days`);
  if (km7 > 10 && kmPrev > 0 && km7 > kmPrev * 1.3) reasons.push(`running went from ${r1(kmPrev)} to ${r1(km7)} km a week (+${Math.round((km7 / kmPrev - 1) * 100)}%)`);

  const insights: Insight[] = [];
  if (reasons.length) {
    insights.push({
      key: "load.spike",
      area: "load",
      severity: reasons.length >= 2 || (ratio !== null && ratio > 2) ? 3 : 2,
      title: `Load jumped this week`,
      finding: `${reasons[0].charAt(0).toUpperCase()}${reasons[0].slice(1)}${reasons.length > 1 ? `, and ${reasons.slice(1).join(", and ")}` : ""}.`,
      target: "Load under 1.5 times your 4-week average; weekly running up 30% at most",
      why: "Sharp jumps above what you are used to go with more injuries. The ratio is a rough signal, not a precise cut-off, so Bloomie reads it alongside the others.",
      sources: ["gabbett2016", "impellizzeri2020", "nielsen2014"],
      action: "Hold next week's load at this week's level or lower before building again.",
      constraints: [
        { key: "after_break", label: "Coming back after a break, on purpose", action: "Build in steps: about 10% more running time a week, with an easier week every 3rd or 4th week." },
        { key: "race", label: "It was a race or test", action: "Fine as a one-off: take 2 easy days and let fatigue come down before the next hard session." },
      ],
      chart: { kind: "bars", fmt: "int", labels: s.slice(-28).map((x) => dayLabel(x.date)), values: s.slice(-28).map((x) => x.tss) },
    });
  }

  const week = s.slice(-7).map((x) => x.tss);
  const wsum = week.reduce((a, b) => a + b, 0);
  const wsd = sd(week);
  if (wsum >= 100 && wsd !== null && wsd > 0) {
    const mono = (mean(week) as number) / wsd;
    monoM.value = r1(mono);
    if (mono > 2) {
      insights.push({
        key: "load.monotony",
        area: "load",
        severity: 2,
        title: `Every day this week carried about the same load`,
        finding: `Monotony ${r1(mono)} (mean daily TSS over its SD), strain ${Math.round(wsum * mono)}.`,
        target: "Monotony under 2.0: clearly hard days and clearly easy days",
        why: "The same load every day with no easy days goes with illness and staleness, even at a moderate total.",
        sources: ["foster1998"],
        action: "Make one day a week clearly easier or off, and one clearly harder, instead of the same load daily.",
        constraints: [],
        chart: { kind: "bars", fmt: "int", labels: s.slice(-7).map((x) => dayLabel(x.date)), values: week },
      });
    }
  }
  const note = `${ratio !== null ? `Load ratio ${ratio.toFixed(2)}` : "Load ratio not available"}${ramp !== null ? `, fitness ${ramp >= 0 ? "+" : ""}${r1(ramp)} in 7 days` : ""}.`;
  return part("load", insights.length ? "gap" : "ok", note, insights, [spikeM, monoM]);
}

// ---------- Consistency ----------

export function checkConsistency(ctx: Ctx): Part {
  const freqM: Measure = { key: "consistency.frequency", label: "Runs a week, 4 weeks", value: null, fmt: "dec1", better: "higher", minChange: 0.5 };
  const longM: Measure = { key: "consistency.long", label: "Longest run, 8 weeks", value: null, fmt: "min", better: "higher", minChange: 5 };
  if (!ctx.acts.some((a) => a.date > addDays(ctx.today, -120))) return part("consistency", "nodata", "No activities in the last 4 months.", [], [freqM, longM]);
  const runs28 = lastActs(ctx, 28).filter(isRun);
  const perWeek = runs28.length / 4;
  freqM.value = perWeek;
  const runs56 = lastActs(ctx, 56).filter(isRun);
  const longest = runs56.length ? Math.max(...runs56.map((a) => a.durationS)) / 60 : 0;
  longM.value = Math.round(longest);

  // Longest stretch without any training in the last 28 days.
  const dates = [...new Set(lastActs(ctx, 28).map((a) => a.date))].sort();
  let gap = 0;
  let prev = addDays(ctx.today, -28);
  for (const d of [...dates, addDays(ctx.today, 1)]) {
    gap = Math.max(gap, daysBetween(prev, d) - 1);
    prev = d;
  }
  const lt1 = ctx.zones.lt1;
  const insights: Insight[] = [];
  if (perWeek < 3) {
    insights.push({
      key: "consistency.frequency",
      area: "consistency",
      severity: perWeek < 2 ? 2 : 1,
      title: `${r1(perWeek)} ${perWeek === 1 ? "run" : "runs"} a week over the last 4 weeks`,
      finding: `${runs28.length} ${runs28.length === 1 ? "run" : "runs"} in 28 days.${gap >= 7 ? ` The longest stretch with no training at all was ${gap} days.` : ""}`,
      target: "3 runs a week as a floor, building towards most days",
      why: "Results of world-class distance runners were best predicted by their volume of easy running, which comes from running often.",
      sources: ["casado2021"],
      action: `Add one short easy run, 20 to 30 min under ${lt1} bpm, on a day you already train.`,
      constraints: [
        { key: "time", label: "Short on time in work weeks", action: "Swap one cross-training session for a 25-minute easy run, or run part of a commute." },
        { key: "injury", label: "Holding back for an injury", action: "Keep the cross-training and add runs back only as the injury allows. Get it checked if it lasts more than 2 weeks." },
      ],
      chart: { kind: "bars", fmt: "int", ...weeklyCounts(ctx, 8, isRun), ref: { value: 3, label: "3 a week" } },
    });
  }
  if (longest < 60) {
    insights.push({
      key: "consistency.long",
      area: "consistency",
      severity: longest < 45 ? 2 : 1,
      title: runs56.length ? `No run over ${longest < 45 ? 45 : 60} min in 8 weeks` : "No runs in 8 weeks",
      finding: runs56.length ? `The longest run since ${dayLabel(addDays(ctx.today, -55))} was ${Math.round(longest)} min.` : "No runs recorded in the last 8 weeks.",
      target: "One run of 60 min or more most weeks",
      why: "The long easy run is the backbone of the easy volume that predicts distance-running results.",
      sources: ["casado2021", "seiler2010"],
      action: "Stretch one easy run by 10 minutes a week until it reaches 70 to 75 minutes.",
      constraints: [{ key: "time", label: "No time for long runs midweek", action: "Put it on the weekend and add 10 minutes a week." }],
    });
  }
  return part("consistency", insights.length ? "gap" : "ok", `${r1(perWeek)} ${perWeek === 1 ? "run" : "runs"} a week, longest run ${Math.round(longest)} min in 8 weeks.`, insights, [freqM, longM]);
}

function weeklyCounts(ctx: Ctx, weeks: number, pred: (a: Act) => boolean) {
  const labels: string[] = [];
  const values: number[] = [];
  for (let w = weeks - 1; w >= 0; w--) {
    const to = addDays(ctx.today, -7 * w);
    const from = addDays(to, -6);
    labels.push(dayLabel(from));
    values.push(ctx.acts.filter((a) => pred(a) && a.date >= from && a.date <= to).length);
  }
  return { labels, values };
}

// ---------- Strength ----------

export function checkStrength(ctx: Ctx): Part {
  const m: Measure = { key: "strength.frequency", label: "Strength sessions a week", value: null, fmt: "dec1", better: "higher", minChange: 0.5 };
  if (!ctx.acts.some((a) => a.date > addDays(ctx.today, -120))) return part("strength", "nodata", "No activities in the last 4 months.", [], [m]);
  const n = lastActs(ctx, 28).filter(isStrength).length;
  const perWeek = n / 4;
  m.value = perWeek;
  const insights: Insight[] = [];
  if (perWeek < 2) {
    insights.push({
      key: "strength.frequency",
      area: "strength",
      severity: perWeek < 1 ? 2 : 1,
      title: perWeek === 0 ? "No strength sessions in 4 weeks" : `Strength ${r1(perWeek)} times a week`,
      finding: `${n} strength sessions in the last 4 weeks.`,
      target: "2 to 3 sessions a week",
      why: "Strength training cut sports injuries by about a third, and 2 to 3 sessions a week improve running economy.",
      sources: ["lauersen2014", "blagrove2018"],
      action: "Add a second 20 to 30 min session: split squats, calf raises and a hip hinge, heavy enough that 6 to 8 reps are hard.",
      constraints: [
        { key: "no_gym", label: "No gym access", action: "Do it at home: single-leg squats, single-leg calf raises and hip thrusts, 3 × 8 to 12 a leg, twice a week." },
        { key: "time", label: "No time for another session", action: "Two 15-minute blocks straight after easy runs count. Keep it to 3 exercises." },
      ],
      chart: { kind: "bars", fmt: "int", ...weeklyCounts(ctx, 8, isStrength), ref: { value: 2, label: "2 a week" } },
    });
  }
  return part("strength", insights.length ? "gap" : "ok", `${r1(perWeek)} strength sessions a week.`, insights, [m]);
}

// ---------- Aerobic fitness ----------

export function checkAerobic(ctx: Ctx): Part {
  const m: Measure = { key: "aerobic.lt2", label: "Threshold pace (LT2)", value: null, fmt: "pace", better: "lower", minChange: 3 };
  const good = ctx.thresholds.filter((t) => t.quality === "good" && t.lt2Mps && t.date <= ctx.today).sort((a, b) => a.date.localeCompare(b.date));
  const now = [...good].reverse().find((t) => t.date >= addDays(ctx.today, -21));
  const then = [...good].reverse().find((t) => t.date <= addDays(ctx.today, -70) && t.date >= addDays(ctx.today, -98));
  if (!now) return part("aerobic", "nodata", "No good threshold estimate in the last 3 weeks.", [], [m]);
  m.value = Math.round(1000 / (now.lt2Mps as number));
  if (!then) return part("aerobic", "nodata", `Threshold ${paceText(m.value)}/km now; needs an estimate from about 12 weeks ago to compare.`, [], [m]);
  const dPct = ((now.lt2Mps as number) / (then.lt2Mps as number) - 1) * 100;
  const dHr = now.hrAt12 !== null && then.hrAt12 !== null ? now.hrAt12 - then.hrAt12 : null;
  const paceNow = 1000 / (now.lt2Mps as number);
  const paceThen = 1000 / (then.lt2Mps as number);
  const weeks = Math.round(daysBetween(then.date, now.date) / 7);
  const insights: Insight[] = [];
  if (dPct < 1 && (dHr === null || dHr > -2)) {
    insights.push({
      key: "aerobic.lt2",
      area: "aerobic",
      severity: dPct < -2 ? 2 : 1,
      title: dPct < -2 ? `Threshold pace slower than ${weeks} weeks ago` : `Threshold pace flat for ${weeks} weeks`,
      finding: `LT2 ${paceText(paceThen)}/km on ${dayLabel(then.date)}, ${paceText(paceNow)}/km now (${dPct >= 0 ? "+" : ""}${r1(dPct)}% speed).${dHr !== null ? ` HR at 12 km/h ${dHr >= 0 ? "+" : ""}${Math.round(dHr)} bpm.` : ""}`,
      target: "Threshold speed up, or HR at 12 km/h down, over 12 weeks",
      why: "A falling HR at a fixed speed and a rising threshold speed are the practical markers of aerobic progress.",
      sources: ["buchheit2014", "casado2023"],
      action: `Add one threshold session a week: 5 × 6 min at about ${paceText(paceNow)}/km with HR under ${ctx.zones.lthr}, 1 min easy jog between.`,
      constraints: [{ key: "no_more_time", label: "Can't run more than now", action: "Keep total time the same: turn one run into threshold intervals and keep every other run easy." }],
      chart: {
        kind: "line",
        fmt: "pace",
        labels: good.filter((t) => t.date >= addDays(ctx.today, -120)).map((t) => dayLabel(t.date)),
        values: good.filter((t) => t.date >= addDays(ctx.today, -120)).map((t) => Math.round(1000 / (t.lt2Mps as number))),
      },
    });
  }
  return part("aerobic", insights.length ? "gap" : "ok", `Threshold ${paceText(paceNow)}/km, ${dPct >= 0 ? "+" : ""}${r1(dPct)}% speed in ${weeks} weeks.`, insights, [m]);
}

// ---------- Stress and life load ----------

export function checkStress(ctx: Ctx): Part {
  const m: Measure = { key: "stress.garmin", label: "Garmin stress, 14-day mean", value: null, fmt: "int", better: "lower", minChange: 3 };
  const s14 = nums(lastDays(ctx, 14).map((d) => d.stress));
  const base = nums(lastDays(ctx, 90, 14).map((d) => d.stress));
  if (s14.length < 7 || base.length < 20) return part("stress", "nodata", "Needs Garmin stress on 7 of the last 14 days.", [], [m]);
  const now = mean(s14) as number;
  const b = mean(base) as number;
  const delta = now - b;
  m.value = Math.round(now);

  // Sleep the night after heavy work days (work load 4 or 5) against other logged days.
  const sleepBy = new Map(ctx.days.map((d) => [d.date, d.sleepH]));
  const logged = ctx.logs.filter((l) => l.workLoad !== null && l.date > addDays(ctx.today, -90));
  const heavy = nums(logged.filter((l) => (l.workLoad as number) >= 4).map((l) => sleepBy.get(addDays(l.date, 1)) ?? null));
  const light = nums(logged.filter((l) => (l.workLoad as number) < 4).map((l) => sleepBy.get(addDays(l.date, 1)) ?? null));
  const workGap = heavy.length >= 4 && light.length >= 4 ? (mean(light) as number) - (mean(heavy) as number) : null;
  const workText = workGap !== null ? ` After heavy work days you slept ${hours(mean(heavy) as number)}, against ${hours(mean(light) as number)} after lighter ones.` : "";

  const insights: Insight[] = [];
  if (delta >= 5 || (workGap !== null && workGap >= 0.5)) {
    insights.push({
      key: "stress.garmin",
      area: "stress",
      severity: delta >= 10 ? 2 : 1,
      title: delta >= 5 ? `All-day stress up ${Math.round(delta)} points on your normal` : `Heavy work days cost you ${Math.round(workGap as number * 60)} min of sleep`,
      finding: `Garmin stress averaged ${Math.round(now)} over 14 days, against ${Math.round(b)} over the 90 days before.${workText}`,
      target: "Stress near your own baseline; sleep protected on heavy days",
      why: "Life stress raises injury risk in athletes, and university athletes got more illness and injury in high-stress weeks.",
      sources: ["ivarsson2017", "hamlin2019"],
      action: "Plan the week around it: put the hard session on your lightest work day and keep heavy work days easy or off.",
      constraints: [{ key: "fixed", label: "Work stress is fixed for now", action: "Lower training load by about 20% for these weeks and make sleep the priority." }],
      chart: { kind: "line", fmt: "int", ...series(ctx, 28, (d) => d.stress), ref: { value: Math.round(b), label: "baseline" } },
    });
  }
  return part("stress", insights.length ? "gap" : "ok", `Garmin stress ${Math.round(now)} against ${Math.round(b)} normally.${workText}`, insights, [m]);
}

// ---------- Injury and illness risk ----------

export function checkRisk(ctx: Ctx): Part {
  const m: Measure = { key: "risk.signals", label: "Risk signals at once", value: 0, fmt: "int", better: "lower", minChange: 1 };
  const signals: string[] = [];
  const ratio = acwr(ctx);
  if (ratio !== null && ratio > 1.3) signals.push(`load ${ratio.toFixed(1)} times your 4-week average`);
  const r = readinessFor(ctx.today, health(ctx));
  if (r.hrv.mean7 !== null && r.hrv.bandLow !== null && r.hrv.mean7 < r.hrv.bandLow) signals.push("HRV 7-day mean under your normal band");
  const sleep3 = nums(lastDays(ctx, 3).map((d) => d.sleepH));
  if (sleep3.length >= 2 && (mean(sleep3) as number) < 6.5) signals.push(`${hours(mean(sleep3) as number)} of sleep over the last ${sleep3.length} nights`);
  if (r.restingHr.delta !== null && r.restingHr.delta >= 5) signals.push(`resting HR ${Math.round(r.restingHr.delta)} bpm above baseline`);
  const logs3 = ctx.logs.filter((l) => l.date > addDays(ctx.today, -3) && l.date <= ctx.today);
  if (logs3.some((l) => l.illness)) signals.push("sickness logged");
  else if (logs3.some((l) => l.pain || (l.soreness ?? 0) >= 4)) signals.push("pain or heavy soreness logged");
  // Once the personal model has learned, it counts as a signal when it rates today at least twice your usual risk.
  const pr = ctx.personalRisk;
  if (pr && pr.prob >= Math.max(0.3, 2 * pr.base)) signals.push(`your own model puts the chance of a bad day in the next 2 days at ${Math.round(pr.prob * 100)}% (usually ${Math.round(pr.base * 100)}%), mostly from ${pr.top}`);
  m.value = signals.length;

  const insights: Insight[] = [];
  if (signals.length >= 2) {
    insights.push({
      key: "risk.signals",
      area: "risk",
      severity: signals.length >= 3 ? 3 : 2,
      title: signals.length >= 3 ? `${signals.length} risk signals at once: consider an easy day` : "Two risk signals at once",
      finding: `${signals.map((s, i) => (i === 0 ? s.charAt(0).toUpperCase() + s.slice(1) : s)).join("; ")}.`,
      target: "No more than one signal at a time",
      why: "Each signal is weak alone; together, short sleep, poor recovery and a load jump go with more illness and injury.",
      sources: ["prather2015", "gabbett2016", "milewski2014"],
      action: "Make today easy or a rest day, and look again tomorrow morning.",
      constraints: [{ key: "key_session", label: "A race or key session is planned", action: "Keep it, but warm up longer, stop if anything hurts, and keep the next 2 days easy." }],
    });
  }
  return part("risk", insights.length ? "gap" : "ok", signals.length ? `${signals.length} ${signals.length === 1 ? "signal" : "signals"}: ${signals.join("; ")}.` : "No risk signals.", insights, [m]);
}

// ---------- Inputs ----------

export function checkInputs(ctx: Ctx): Part {
  const n = ctx.logs.filter((l) => l.date > addDays(ctx.today, -14) && l.date <= ctx.today).length;
  const m: Measure = { key: "inputs.wellness", label: "Wellness logs, 14 days", value: n, fmt: "int", better: "higher", minChange: 3 };
  if (n >= 4) return part("inputs", "ok", `Wellness logged on ${n} of the last 14 days.`, [], [m]);
  return part(
    "inputs",
    "gap",
    `Wellness logged on ${n} of the last 14 days.`,
    [
      {
        key: "inputs.wellness",
        area: "inputs",
        severity: 1,
        title: `Wellness logged on ${n} of the last 14 days`,
        finding: "Without logs, the soreness, sickness and work-load parts of the risk and stress checks are off.",
        target: "A log most mornings",
        why: "Garmin sees your body but not how you feel or how heavy work is; those are the signals that explain the rest.",
        sources: [],
        action: "Log soreness, stress and work load each morning on the Metrics page. It takes about a minute.",
        constraints: [],
      },
    ],
    [m],
  );
}

// ---------- All ----------

export const CHECKS = [checkRisk, checkRecovery, checkSleep, checkLoad, checkIntensity, checkConsistency, checkStrength, checkAerobic, checkStress, checkInputs];

export function runChecks(ctx: Ctx): CheckOutput {
  const out: CheckOutput = { areas: [], insights: [], measures: [] };
  for (const check of CHECKS) {
    const p = check(ctx);
    out.areas.push(p.area);
    out.insights.push(...p.insights);
    out.measures.push(...p.measures);
  }
  return out;
}

/** The same data as it was at the end of `date`: later rows dropped. */
export function asOf(ctx: Ctx, date: string): Ctx {
  return {
    ...ctx,
    today: date,
    days: ctx.days.filter((d) => d.date <= date),
    acts: ctx.acts.filter((a) => a.date <= date),
    load: ctx.load.filter((l) => l.date <= date),
    thresholds: ctx.thresholds.filter((t) => t.date <= date),
    logs: ctx.logs.filter((l) => l.date <= date),
    personalRisk: date === ctx.today ? ctx.personalRisk : null,
  };
}
