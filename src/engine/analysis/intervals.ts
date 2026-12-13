// Intervals, rep by rep: find the work bouts in a session and grade each one
// against what was planned.
//
// Where the reps come from, in order of trust:
//   1. Laps from a structured workout on the watch. Garmin marks each lap
//      warmup, interval, recovery, rest or cooldown, so a file with both work
//      and non-work laps has its reps already cut. Back-to-back work laps (auto
//      laps inside one long block) can be merged into one rep.
//   2. Detected efforts: speed (or power) smoothed over 10 s, split into "on"
//      and "off" with two-means clustering, on-stretches of 40 s or more kept.
// With a planned session, the list whose length matches the planned reps wins.
//
// Grading a rep against its target:
//   HR target: average HR after the first minute (HR lags the effort), hit if
//     inside the range, close if within 3 bpm of it, missed otherwise.
//   Pace target: average pace, hit if inside, close if within 3%, else missed.
//   Any rep under 85% of its planned time or distance is missed (cut short);
//     85–95% turns a hit into close.
import type { Target, Zone } from "../plan/library.ts";
import { avgSpeed, clean, mean, median, rolling, windowSpeed, type Sample } from "./samples.ts";

export type LapIn = {
  lap_index: number;
  start_time: string | null;
  duration_s: number | null;
  distance_m: number | null;
  avg_hr: number | null;
  max_hr: number | null;
  avg_speed_mps: number | null;
  intensity: string | null;
};

export type PlannedRep = {
  label: string;
  seconds?: number;
  metres?: number;
  zone: Zone;
  target: Target;
  /** Pace range (s/km) used instead of an HR target for reps under 4 min, where HR can't settle. */
  shortPace?: { slow: number; fast: number };
};

/** Reps shorter than this are graded by pace, not HR, when a pace range is known. */
export const HR_SETTLE_SECONDS = 240;

export type Grade = "hit" | "close" | "missed";

export type Rep = {
  n: number;
  /** Seconds from the start of the activity. */
  startS: number;
  seconds: number;
  metres: number | null;
  speedMps: number | null;
  powerW: number | null;
  hr: number | null;
  /** HR used for grading: the rep after its first minute. */
  hrSettled: number | null;
  hrMax: number | null;
  /** HR in the second half of the rep minus the first half, bpm. */
  hrDrift: number | null;
  laps: number[];
  planned: PlannedRep | null;
  grade: Grade | null;
  note: string | null;
};

export type IntervalSummary = {
  method: "plan-laps" | "plan-detected" | "laps" | "detected";
  reps: Rep[];
  planned: number | null;
  hit: number;
  close: number;
  missed: number;
  /** (slowest − fastest) ÷ median pace (or power), as a percentage. */
  spreadPct: number | null;
  /** Last rep's settled HR minus the first's, bpm. */
  hrRise: number | null;
  /** Last rep's pace (or power) against the first, % (negative = slower or weaker). */
  fadePct: number | null;
  headline: string;
};

const WORK = new Set(["interval", "active"]);
const NON_WORK = new Set(["warmup", "cooldown", "recovery", "rest"]);

type Seg = { start: number; end: number; laps: number[] };

/** Seconds from the first sample to each lap's start (or summed durations without a file). */
function lapStarts(laps: LapIn[], t0: number | null): number[] {
  let acc = 0;
  return laps.map((l) => {
    const fromFile = t0 !== null && l.start_time ? Date.parse(l.start_time) / 1000 - t0 : null;
    const at = fromFile !== null && Number.isFinite(fromFile) ? fromFile : acc;
    acc = at + Number(l.duration_s ?? 0);
    return at;
  });
}

export function isStructured(laps: LapIn[]): boolean {
  return laps.some((l) => WORK.has(l.intensity ?? "")) && laps.some((l) => NON_WORK.has(l.intensity ?? ""));
}

/** Work laps as segments; merged joins back-to-back work laps into one. */
export function workSegments(laps: LapIn[], t0: number | null, merged: boolean): Seg[] {
  if (!isStructured(laps)) return [];
  const starts = lapStarts(laps, t0);
  const out: Seg[] = [];
  laps.forEach((l, i) => {
    if (!WORK.has(l.intensity ?? "")) return;
    const d = Number(l.duration_s ?? 0);
    if (d < 15 && Number(l.distance_m ?? 0) < 60) return; // a stray button press
    const seg = { start: starts[i], end: starts[i] + d, laps: [l.lap_index] };
    const prev = out[out.length - 1];
    if (merged && prev && prev.laps[prev.laps.length - 1] === laps[i - 1]?.lap_index && WORK.has(laps[i - 1]?.intensity ?? "")) {
      prev.end = seg.end;
      prev.laps.push(l.lap_index);
    } else out.push(seg);
  });
  return out;
}

/** Efforts found in the speed or power trace. */
export function detectEfforts(samples: Sample[], basis: "speed" | "power" = "speed", minSeconds = 40): Seg[] {
  const s = clean(samples);
  if (s.length < 120) return [];
  const x = basis === "power" ? rolling(s, s.map((r) => r.powerW ?? null), 10) : windowSpeed(s, 10);
  const floor = basis === "power" ? 30 : 1.0;
  const vals = x.filter((v): v is number => v !== null && v > floor).sort((a, b) => a - b);
  if (vals.length < 60) return [];
  let lo = vals[Math.floor(vals.length * 0.2)];
  let hi = vals[Math.floor(vals.length * 0.9)];
  for (let k = 0; k < 12; k++) {
    const mid = (lo + hi) / 2;
    const a = vals.filter((v) => v <= mid);
    const b = vals.filter((v) => v > mid);
    if (!a.length || !b.length) return [];
    lo = a.reduce((p, c) => p + c, 0) / a.length;
    hi = b.reduce((p, c) => p + c, 0) / b.length;
  }
  if (hi / lo < 1.15) return []; // a steady session
  const thr = (lo + hi) / 2;
  const t0 = s[0].t;
  const segs: Seg[] = [];
  let open: number | null = null;
  let lastOn = 0;
  s.forEach((r, i) => {
    const on = (x[i] ?? 0) > thr;
    const at = r.t - t0;
    if (on) {
      if (open === null) open = at;
      else if (at - lastOn > 12) {
        segs.push({ start: open, end: lastOn, laps: [] });
        open = at;
      }
      lastOn = at;
    }
  });
  if (open !== null) segs.push({ start: open, end: lastOn, laps: [] });
  // The 10 s window lags the effort by about 5 s.
  const kept = segs.map((g) => ({ ...g, start: Math.max(0, g.start - 5), end: Math.max(g.start, g.end - 5) })).filter((g) => g.end - g.start >= minSeconds);
  const total = s[s.length - 1].t - t0;
  const onTime = kept.reduce((p, g) => p + g.end - g.start, 0);
  if (!kept.length || onTime > total * 0.7) return [];
  if (kept.length === 1 && kept[0].end - kept[0].start < 480) return [];
  return kept.slice(0, 60);
}

function measure(seg: Seg, n: number, s: Sample[], laps: LapIn[]): Rep {
  const seconds = seg.end - seg.start;
  const t0 = s.length ? s[0].t : 0;
  const inside = s.filter((r) => r.t - t0 >= seg.start && r.t - t0 < seg.end);
  const fromLaps = laps.filter((l) => seg.laps.includes(l.lap_index));
  if (inside.length >= 10) {
    const lag = seconds >= 120 ? Math.min(60, seconds * 0.25) : 0;
    const settled = inside.filter((r) => r.t - t0 >= seg.start + lag);
    const halfAt = seg.start + lag + (seconds - lag) / 2;
    const h1 = mean(settled.filter((r) => r.t - t0 < halfAt).map((r) => r.hr));
    const h2 = mean(settled.filter((r) => r.t - t0 >= halfAt).map((r) => r.hr));
    const sp = avgSpeed(inside);
    const hrs = inside.map((r) => r.hr).filter((h): h is number => h !== null && h > 40);
    const lapMetres = fromLaps.reduce((p, l) => p + Number(l.distance_m ?? 0), 0);
    return {
      n,
      startS: seg.start,
      seconds,
      metres: lapMetres > 0 ? lapMetres : sp !== null ? sp * seconds : null,
      speedMps: lapMetres > 0 && seconds > 0 ? lapMetres / seconds : sp,
      powerW: mean(inside.map((r) => r.powerW ?? null)),
      hr: mean(hrs),
      hrSettled: mean(settled.map((r) => r.hr)),
      hrMax: hrs.length ? Math.max(...hrs) : null,
      hrDrift: seconds >= 120 && h1 !== null && h2 !== null ? h2 - h1 : null,
      laps: seg.laps,
      planned: null,
      grade: null,
      note: null,
    };
  }
  // No file: lap averages only.
  const dur = fromLaps.reduce((p, l) => p + Number(l.duration_s ?? 0), 0) || seconds;
  const dist = fromLaps.reduce((p, l) => p + Number(l.distance_m ?? 0), 0);
  const hr = dur ? fromLaps.reduce((p, l) => p + Number(l.avg_hr ?? 0) * Number(l.duration_s ?? 0), 0) / dur : null;
  const maxes = fromLaps.map((l) => Number(l.max_hr ?? 0)).filter((v) => v > 0);
  return {
    n,
    startS: seg.start,
    seconds: dur,
    metres: dist || null,
    speedMps: dist && dur ? dist / dur : null,
    powerW: null,
    hr: hr || null,
    hrSettled: hr || null,
    hrMax: maxes.length ? Math.max(...maxes) : null,
    hrDrift: null,
    laps: seg.laps,
    planned: null,
    grade: null,
    note: null,
  };
}

const pace = (mps: number) => {
  const s = Math.round(1000 / mps);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

export function gradeRep(r: Rep, p: PlannedRep): { grade: Grade; note: string } {
  const planned = p.metres ?? p.seconds ?? null;
  const done = p.metres !== undefined ? r.metres : r.seconds;
  const ratio = planned && done !== null ? done / planned : 1;
  if (ratio < 0.85) {
    const what = p.metres !== undefined ? `${Math.round(done ?? 0)} of ${p.metres} m` : `${Math.round((done ?? 0) / 6) / 10} of ${Math.round(p.seconds! / 6) / 10} min`;
    return { grade: "missed", note: `Cut short: ${what}` };
  }
  let g: Grade = "hit";
  let note = "";
  const short = p.target.kind === "hr" && r.seconds < HR_SETTLE_SECONDS && p.shortPace && r.speedMps !== null;
  const t: Target = short ? { kind: "pace", slow: p.shortPace!.slow, fast: p.shortPace!.fast } : p.target;
  if (t.kind === "hr") {
    const v = r.hrSettled ?? r.hr;
    if (v === null) note = "No heart rate";
    else {
      const hr = Math.round(v);
      note = `${hr} bpm, target ${t.low}–${t.high}`;
      if (hr > t.high + 3 || hr < t.low - 3) g = "missed";
      else if (hr > t.high || hr < t.low) g = "close";
      if (hr > t.high) note += " (too hard)";
      else if (hr < t.low) note += " (too easy)";
    }
  } else if (t.kind === "pace") {
    if (r.speedMps === null) note = "No pace";
    else {
      const sec = 1000 / r.speedMps;
      note = `${pace(r.speedMps)}/km, target ${pace(1000 / t.fast)}–${pace(1000 / t.slow)}`;
      const off = sec < t.fast ? (t.fast - sec) / t.fast : sec > t.slow ? (sec - t.slow) / t.slow : 0;
      if (off > 0.03) g = "missed";
      else if (off > 0) g = "close";
      if (sec < t.fast) note += " (too fast)";
      else if (sec > t.slow) note += " (too slow)";
    }
  } else note = "Done";
  if (short) note += "; short rep, graded by pace because HR lags";
  if (ratio < 0.95 && g === "hit") {
    g = "close";
    note += `, ${Math.round(ratio * 100)}% of planned`;
  }
  return { grade: g, note };
}

/** Find, measure and (with a plan) grade the reps of one session. */
export function analyzeIntervals(input: { samples: Sample[]; laps: LapIn[]; planned: PlannedRep[] | null; basis?: "speed" | "power" }): IntervalSummary | null {
  const s = clean(input.samples);
  const t0 = s.length ? s[0].t : null;
  const basis = input.basis ?? "speed";
  const laps = [...input.laps].sort((a, b) => a.lap_index - b.lap_index);
  const planned = input.planned?.length ? input.planned : null;

  const lapSegs = workSegments(laps, t0, false);
  const merged = workSegments(laps, t0, true);
  const shortest = planned ? Math.min(...planned.map((p) => p.seconds ?? (p.metres ?? 400) / 5)) : 40;
  const detected = s.length ? detectEfforts(s, basis, Math.max(15, Math.min(40, shortest * 0.6))) : [];

  let segs: Seg[] = [];
  let method: IntervalSummary["method"] = "laps";
  if (planned) {
    const options: [Seg[], IntervalSummary["method"]][] = [
      [lapSegs, "plan-laps"],
      [merged, "plan-laps"],
      [detected, "plan-detected"],
    ];
    const exact = options.find(([o]) => o.length === planned.length);
    const best = exact ?? options.filter(([o]) => o.length).sort((a, b) => Math.abs(a[0].length - planned.length) - Math.abs(b[0].length - planned.length))[0];
    if (best) [segs, method] = best;
  } else if (merged.length) {
    segs = merged;
    method = "laps";
  } else {
    segs = detected;
    method = "detected";
  }
  if (!segs.length) return null;

  const reps = segs.map((g, i) => measure(g, i + 1, s, laps));
  if (planned) {
    reps.forEach((r, i) => {
      const p = planned[i];
      if (!p) {
        r.note = "Extra, not in the plan";
        return;
      }
      r.planned = p;
      const gr = gradeRep(r, p);
      r.grade = gr.grade;
      r.note = gr.note;
    });
  }

  const outputs = reps.map((r) => (basis === "power" ? r.powerW : r.speedMps)).filter((v): v is number => v !== null && v > 0);
  const med = median(outputs);
  const spreadPct = outputs.length >= 2 && med ? ((Math.max(...outputs) - Math.min(...outputs)) / med) * 100 : null;
  const firstOut = basis === "power" ? reps[0].powerW : reps[0].speedMps;
  const lastOut = basis === "power" ? reps[reps.length - 1].powerW : reps[reps.length - 1].speedMps;
  const fadePct = reps.length >= 2 && firstOut && lastOut ? ((lastOut - firstOut) / firstOut) * 100 : null;
  const h1 = reps[0].hrSettled;
  const h2 = reps[reps.length - 1].hrSettled;
  const hrRise = reps.length >= 2 && h1 !== null && h2 !== null ? h2 - h1 : null;
  const count = (g: Grade) => reps.filter((r) => r.grade === g).length;

  const sum: IntervalSummary = { method, reps, planned: planned?.length ?? null, hit: count("hit"), close: count("close"), missed: count("missed"), spreadPct, hrRise, fadePct, headline: "" };
  sum.headline = headline(sum, basis);
  return sum;
}

function headline(x: IntervalSummary, basis: "speed" | "power"): string {
  const n = x.reps.length;
  const reps = `${n} ${n === 1 ? "rep" : "reps"}`;
  if (x.planned) {
    const missing = x.planned > n ? `; ${x.planned - n} planned ${x.planned - n === 1 ? "rep" : "reps"} not found` : "";
    if (x.missed === 0 && x.close === 0) return `All ${n} reps on target${missing}.`;
    return `${x.hit} of ${x.planned} reps on target, ${x.close} close, ${x.missed} missed${missing}.`;
  }
  const parts = [`${reps} found`];
  if (x.fadePct !== null && n >= 3) {
    const word = basis === "power" ? "power" : "pace";
    if (x.fadePct < -4) parts.push(`${word} faded ${Math.abs(Math.round(x.fadePct))}% from first to last`);
    else if (x.spreadPct !== null && x.spreadPct < 5) parts.push(`even ${word} (within ${Math.max(1, Math.round(x.spreadPct))}%)`);
  }
  if (x.hrRise !== null && n >= 3 && x.hrRise >= 5) parts.push(`HR rose ${Math.round(x.hrRise)} bpm across the set`);
  return `${parts.join(", ")}.`;
}
