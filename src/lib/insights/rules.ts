// Gap checks. Each rule looks at your recent data and returns a finding, or
// nothing. Rules are pure functions of the data they are given, evaluated for
// one date, so the engine can also run them for earlier dates (to tell new
// gaps from lasting ones, and to check whether an action worked).
import { addDays } from "../metrics/dates.ts";
import { readinessFor, type HealthDay } from "../metrics/readiness.ts";
import { sportFamily } from "../sports.ts";
import { intensitySplit } from "../intensity.ts";

export type Area = "sleep" | "recovery" | "intensity" | "load" | "consistency" | "strength" | "fitness" | "stress" | "risk";

export type Constraint = { key: string; label: string; action: string };

export type Finding = {
  key: string; // stable rule id
  area: Area;
  severity: "high" | "medium" | "low";
  title: string;
  detail: string; // what was found, with numbers
  why: string; // research line
  source: string; // SOURCES key
  action: string;
  constraints: Constraint[]; // alternative actions when the default does not fit
  metric: { label: string; value: number; unit: string; better: "higher" | "lower" };
};

export type Data = {
  health: { date: string; hrv_ms: number | null; resting_hr: number | null; sleep_h: number | null }[];
  acts: { id: number; local_date: string; sport: string; duration_s: number | null; distance_m: number | null; avg_hr: number | null }[];
  laps: { activity_id: number; duration_s: number | null; avg_hr: number | null }[];
  logs: { date: string; stress: number | null; work_load: number | null; illness: boolean; pain: boolean }[];
  estimates: { date: string; hr_at_12kmh: number | null }[];
  bands: { lthr: number; lt1: number };
};

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const r1 = (x: number) => Math.round(x * 10) / 10;
const inWindow = <T extends { date?: string; local_date?: string }>(rows: T[], from: string, to: string) =>
  rows.filter((r) => {
    const d = (r.date ?? r.local_date) as string;
    return d >= from && d <= to;
  });

export function sleepRule(d: Data, date: string): Finding | null {
  const nights = inWindow(d.health, addDays(date, -13), date).map((h) => h.sleep_h).filter((v): v is number => v !== null && v > 1);
  if (nights.length < 7) return null;
  const avg = mean(nights) as number;
  const last7 = inWindow(d.health, addDays(date, -6), date).map((h) => h.sleep_h).filter((v): v is number => v !== null && v > 1);
  const under6 = last7.filter((v) => v < 6).length;
  if (avg >= 7 && under6 < 3) return null;
  return {
    key: "sleep_short",
    area: "sleep",
    severity: avg < 6.3 || under6 >= 4 ? "high" : "medium",
    title: "Short sleep",
    detail: `You averaged ${r1(avg)} h over the last 14 nights, with ${under6} of the last 7 under 6 h.`,
    why: "Adults need 7 to 9 hours and athletes likely more; under 6 hours roughly quadruples the odds of catching a cold.",
    source: avg < 6.3 || under6 >= 3 ? "prather2015" : "walsh2021",
    action: "Go to bed 30 minutes earlier on five nights this week, and keep the same wake-up time.",
    constraints: [
      { key: "work_days", label: "I can't sleep longer on work days", action: "Keep weekday bedtimes, take a 20-minute nap before 3 pm when you can, and sleep in on weekends." },
      { key: "falling_asleep", label: "I struggle to fall asleep", action: "Skip naps, keep a fixed wake-up time, and stop screens 30 minutes before bed." },
      { key: "late_training", label: "I train late in the evening", action: "Move hard sessions to before 7 pm where you can; keep late sessions easy." },
    ],
    metric: { label: "Average sleep, 14 nights", value: r1(avg), unit: "h", better: "higher" },
  };
}

function healthDays(d: Data): HealthDay[] {
  return d.health.map((h) => ({ date: h.date, hrvMs: h.hrv_ms === null ? null : Number(h.hrv_ms), restingHr: h.resting_hr === null ? null : Number(h.resting_hr), sleepH: h.sleep_h === null ? null : Number(h.sleep_h) }));
}

export function hrvRule(d: Data, date: string): Finding | null {
  const hist = healthDays(d);
  const days = Array.from({ length: 7 }, (_, i) => readinessFor(addDays(date, -i), hist));
  const today = days[0];
  if (today.hrv.mean7 === null || today.hrv.bandLow === null) return null;
  const belowDays = days.filter((r) => r.hrv.mean7 !== null && r.hrv.bandLow !== null && r.hrv.mean7 < r.hrv.bandLow).length;
  if (belowDays < 3) return null;
  const rhrUp = today.restingHr.delta !== null && today.restingHr.delta > 3;
  return {
    key: "hrv_low",
    area: "recovery",
    severity: rhrUp || belowDays >= 5 ? "high" : "medium",
    title: "HRV below your normal range",
    detail: `Your 7-day HRV average (${today.hrv.mean7} ms) has been under your normal range (${today.hrv.bandLow} to ${today.hrv.bandHigh} ms) on ${belowDays} of the last 7 days${rhrUp ? `, and resting HR is ${today.restingHr.delta} bpm above your 30-day baseline` : ""}.`,
    why: rhrUp ? "HRV down together with resting HR up, outside a taper, points to accumulated fatigue." : "A 7-day HRV average under your own 60-day range is a sign your body is not absorbing the load.",
    source: rhrUp ? "buchheit2014" : "ais2023",
    action: "Keep the next 2 to 3 days easy or rest, and protect your sleep until the 7-day average is back in range.",
    constraints: [
      { key: "race_soon", label: "I have a key session I can't move", action: "Do the key session, but make the days either side fully easy and shorten the warm-down." },
      { key: "life_stress", label: "It's work or life stress, not training", action: "Drop intensity for now and keep easy runs short; stress and training load add up." },
    ],
    metric: { label: "HRV, 7-day average", value: today.hrv.mean7, unit: "ms", better: "higher" },
  };
}

export function intensityRule(d: Data, date: string): Finding | null {
  const from = addDays(date, -27);
  const acts = inWindow(d.acts, from, date).filter((a) => a.avg_hr !== null || d.laps.some((l) => l.activity_id === a.id));
  let easy = 0;
  let total = 0;
  for (const a of acts) {
    const own = d.laps.filter((l) => l.activity_id === a.id);
    const s = own.length ? intensitySplit(own, d.bands.lthr, d.bands.lt1) : intensitySplit([{ duration_s: a.duration_s, avg_hr: a.avg_hr }], d.bands.lthr, d.bands.lt1);
    easy += s.easy;
    total += s.easy + s.threshold + s.hard;
  }
  if (total < 2 * 3600) return null;
  const share = easy / total;
  if (share >= 0.75) return null;
  const easyRunHrs = inWindow(d.acts, from, date)
    .filter((a) => sportFamily(a.sport) === "run" && a.avg_hr !== null && Number(a.avg_hr) <= d.bands.lthr)
    .map((a) => Number(a.avg_hr));
  const medianRunHr = easyRunHrs.length ? easyRunHrs.sort((a, b) => a - b)[Math.floor(easyRunHrs.length / 2)] : null;
  return {
    key: "intensity_easy_share",
    area: "intensity",
    severity: share < 0.6 ? "high" : "medium",
    title: "Too little easy training",
    detail: `Only ${Math.round(share * 100)}% of your training time in the last 4 weeks was easy (under ${d.bands.lt1} bpm)${medianRunHr ? `; your typical run averages ${medianRunHr} bpm` : ""}.`,
    why: "Well-trained endurance athletes do about 75 to 80% of their training below the first threshold; the Norwegian method relies on easy days being truly easy.",
    source: "stoggl2015",
    action: `Run easy days by heart rate: stay under ${d.bands.lt1} bpm, even if that means a slower pace.`,
    constraints: [
      { key: "hilly", label: "My routes are hilly", action: `Walk the steep parts so your heart rate stays under ${d.bands.lt1} bpm, or pick a flat loop for easy days.` },
      { key: "feels_too_slow", label: "Running that slow feels awkward", action: "Use run-walk (4 min run, 1 min walk) to stay under the cap while your easy pace improves." },
      { key: "wrist_hr", label: "I run with wrist HR, not a chest strap", action: "Wear a chest strap for a week to check; wrist sensors often read high at running cadence." },
    ],
    metric: { label: "Easy share, 4 weeks", value: Math.round(share * 100), unit: "%", better: "higher" },
  };
}

export function weeklyRunKm(d: Data, weekEnd: string): number {
  return inWindow(d.acts, addDays(weekEnd, -6), weekEnd)
    .filter((a) => sportFamily(a.sport) === "run")
    .reduce((acc, a) => acc + Number(a.distance_m ?? 0) / 1000, 0);
}

export function loadSpikeRule(d: Data, date: string): Finding | null {
  const thisWeek = weeklyRunKm(d, date);
  const lastWeek = weeklyRunKm(d, addDays(date, -7));
  const twoAgo = weeklyRunKm(d, addDays(date, -14));
  const base = Math.max(lastWeek, (lastWeek + twoAgo) / 2);
  if (thisWeek < 10) return null;
  const rise = base > 0 ? thisWeek / base - 1 : Infinity;
  if (rise <= 0.3) return null;
  const cap = Math.round(base * 1.3);
  return {
    key: "load_spike",
    area: "load",
    severity: rise > 0.6 ? "high" : "medium",
    title: "Running distance jumped",
    detail: `You ran ${r1(thisWeek)} km in the last 7 days against ${r1(base)} km before, a ${Number.isFinite(rise) ? `${Math.round(rise * 100)}%` : "large"} rise.`,
    why: "In a cohort of 874 runners, rises over 30% went with more distance-related injuries; the result was not statistically certain, but the authors advise staying under 30%.",
    source: "nielsen2014",
    action: `Keep next week's running to about ${cap > 0 ? cap : Math.round(thisWeek)} km, then build again.`,
    constraints: [
      { key: "returning", label: "I'm returning after a break on purpose", action: "Build over 3 to 4 weeks: add no more than one session or 10 minutes a week, and keep it all easy." },
    ],
    metric: { label: "Running, last 7 days", value: r1(thisWeek), unit: "km", better: "lower" },
  };
}

export function consistencyRule(d: Data, date: string): Finding | null {
  const weeks = Array.from({ length: 8 }, (_, i) => addDays(date, -7 * i));
  const counts = weeks.map((end) => inWindow(d.acts, addDays(end, -6), end).length);
  const active = d.acts.some((a) => a.local_date <= date && a.local_date > addDays(date, -56));
  if (!active) return null;
  const good = counts.filter((c) => c >= 3).length;
  const share = good / weeks.length;
  if (share >= 0.8) return null;
  return {
    key: "consistency",
    area: "consistency",
    severity: share < 0.5 ? "high" : "medium",
    title: "Training is on and off",
    detail: `Only ${good} of the last 8 weeks had 3 or more sessions.`,
    why: "In a 5-year track and field study, athletes who completed over 80% of their planned weeks were about 7 times as likely to reach their goal.",
    source: "raysmith2016",
    action: "Fix three training slots in your calendar each week and protect them like meetings.",
    constraints: [
      { key: "busy_work", label: "Work makes fixed slots hard", action: "Aim for three short sessions: two 30-minute easy runs and one 20-minute strength session count." },
      { key: "travel", label: "I travel a lot", action: "Keep a hotel routine: one 30-minute run and one bodyweight session per trip day." },
    ],
    metric: { label: "Weeks with 3+ sessions, of 8", value: good, unit: "", better: "higher" },
  };
}

export function strengthRule(d: Data, date: string): Finding | null {
  const runs = inWindow(d.acts, addDays(date, -27), date).filter((a) => sportFamily(a.sport) === "run").length;
  if (runs < 4) return null;
  const sessions = inWindow(d.acts, addDays(date, -27), date).filter((a) => sportFamily(a.sport) === "strength").length;
  const perWeek = sessions / 4;
  if (perWeek >= 2) return null;
  return {
    key: "strength",
    area: "strength",
    severity: perWeek < 1 ? "medium" : "low",
    title: "Not enough strength work",
    detail: `You averaged ${r1(perWeek)} strength sessions a week over the last 4 weeks.`,
    why: "Two to three strength sessions a week improved running economy by about 2 to 8% across 24 studies.",
    source: "blagrove2018",
    action: "Do two 30-minute sessions a week: heavy squats or deadlifts, calf raises, and a few jumps or hops.",
    constraints: [
      { key: "no_gym", label: "I have no gym", action: "Do a bodyweight circuit twice a week: split squats, single-leg calf raises, step-ups and skipping." },
      { key: "no_time", label: "I have no time for extra sessions", action: "Add 15 minutes of strength straight after two easy runs." },
    ],
    metric: { label: "Strength sessions per week", value: r1(perWeek), unit: "", better: "higher" },
  };
}

export function fitnessTrendRule(d: Data, date: string): Finding | null {
  const est = d.estimates.filter((e) => e.hr_at_12kmh !== null && e.date <= date).sort((a, b) => (a.date < b.date ? -1 : 1));
  if (est.length < 2) return null;
  const now = est[est.length - 1];
  const then = [...est].reverse().find((e) => e.date <= addDays(now.date, -42));
  if (!then || now.date < addDays(date, -14)) return null;
  const change = Number(now.hr_at_12kmh) - Number(then.hr_at_12kmh);
  if (change < 3) return null;
  return {
    key: "fitness_drop",
    area: "fitness",
    severity: change >= 6 ? "medium" : "low",
    title: "Aerobic fitness slipping",
    detail: `Your heart rate at 12 km/h rose from ${Math.round(Number(then.hr_at_12kmh))} to ${Math.round(Number(now.hr_at_12kmh))} bpm over 6 weeks.`,
    why: "Heart rate at a fixed running speed tracks endurance fitness; a rising value means detraining.",
    source: "vesterinen2014",
    action: "Rebuild the base with 3 to 4 easy runs a week before adding threshold sessions.",
    constraints: [],
    metric: { label: "HR at 12 km/h", value: Math.round(Number(now.hr_at_12kmh)), unit: "bpm", better: "lower" },
  };
}

export function stressRule(d: Data, date: string): Finding | null {
  const logs = inWindow(d.logs, addDays(date, -6), date);
  const heavy = logs.filter((l) => (l.stress ?? 0) >= 4 || (l.work_load ?? 0) >= 4).length;
  if (heavy < 3) return null;
  const sleep = mean(inWindow(d.health, addDays(date, -6), date).map((h) => h.sleep_h).filter((v): v is number => v !== null && v > 1));
  if (sleep !== null && sleep >= 7) return null;
  return {
    key: "stress_load",
    area: "stress",
    severity: "medium",
    title: "Heavy days stacking up",
    detail: `You logged high stress or a heavy work day on ${heavy} of the last 7 days${sleep !== null ? `, with ${r1(sleep)} h average sleep` : ""}.`,
    why: "Stress is one of the most reported injury risk factors in athletes, though the evidence is still uncertain.",
    source: "psychosocial2022",
    action: "On heavy work days, swap hard sessions for easy ones and keep them short.",
    constraints: [],
    metric: { label: "Heavy days, last 7", value: heavy, unit: "", better: "lower" },
  };
}

export function riskRule(d: Data, date: string, others: Finding[]): Finding | null {
  const signals: string[] = [];
  const last3 = inWindow(d.health, addDays(date, -2), date).map((h) => h.sleep_h).filter((v): v is number => v !== null && v > 1);
  if (last3.length && (mean(last3) as number) < 6) signals.push("short sleep");
  if (others.some((f) => f.key === "hrv_low")) signals.push("low HRV");
  const r = readinessFor(date, healthDays(d));
  if (r.restingHr.delta !== null && r.restingHr.delta > 5) signals.push("raised resting HR");
  if (others.some((f) => f.key === "load_spike")) signals.push("a load spike");
  if (inWindow(d.logs, addDays(date, -2), date).some((l) => l.illness || l.pain)) signals.push("logged illness or pain");
  if (signals.length < 2) return null;
  return {
    key: "risk_combo",
    area: "risk",
    severity: "high",
    title: "Several warning signs at once",
    detail: `Right now you have ${signals.join(", ")}.`,
    why: "Short sleep raises infection risk, and low HRV with raised resting HR signals accumulated fatigue; together they are the time to back off.",
    source: "buchheit2014",
    action: "Make today a rest or very easy day and get to bed early.",
    constraints: [],
    metric: { label: "Warning signs", value: signals.length, unit: "", better: "lower" },
  };
}

export function evaluate(d: Data, date: string): Finding[] {
  const base = [sleepRule, hrvRule, intensityRule, loadSpikeRule, consistencyRule, strengthRule, fitnessTrendRule, stressRule].map((r) => r(d, date)).filter((f): f is Finding => f !== null);
  const risk = riskRule(d, date, base);
  return risk ? [risk, ...base] : base;
}
