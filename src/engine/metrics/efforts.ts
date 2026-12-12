// Per-run effort profile, computed once from the .FIT file's second-by-second records.
//
// Two things are kept per run, both small enough to store as JSON:
//   1. Best efforts: the longest distance covered in any window of a given
//      duration (the mean-maximal speed curve), with the average HR and net
//      grade of that window. The rolling threshold estimate fits critical
//      speed to the best of these across a training window, the way
//      Smyth & Muniz-Pumares (2020) did with Strava data.
//   2. Steady segments: 5-minute blocks at near-constant speed on flat ground,
//      with their average speed and HR. A rolling HR-speed regression on these
//      gives the heart rate at any pace, including threshold pace.

import type { FitRecord } from "../../lib/garmin/fit.ts";

/** Durations, in seconds, for best efforts. 3 to 15 min feed the critical speed fit. */
export const EFFORT_DURATIONS = [60, 120, 180, 240, 300, 360, 480, 600, 720, 900, 1200, 1800, 2400, 3600] as const;

const MAX_GAP_S = 10; // longer gaps (auto-pause, signal loss) split the run into blocks
const MAX_SPEED_MPS = 8; // above this, a 1 s distance jump is a GPS glitch
const MAX_EFFORT_GRADE = 0.02; // best efforts must be within +-2% net grade
const SEGMENT_S = 300;
const SEGMENT_SKIP_S = 600; // skip the first 10 min: HR has not settled
const SEGMENT_MAX_START_S = 4200; // and stop after ~70 min, before cardiac drift dominates
const SEGMENT_MAX_CV = 0.06; // speed variation across 30 s averages
const SEGMENT_MAX_GRADE = 0.02;
const SEGMENT_SPEED_RANGE: [number, number] = [2.0, 7.0];

export type BestEffort = {
  /** Distance covered in the window, metres. */
  d: number;
  /** Average HR in that window, or null without HR. */
  hr: number | null;
  /** Net grade of the window (rise / distance). */
  g: number;
};

export type SteadySegment = {
  /** Start, seconds from the start of the run. */
  t: number;
  /** Mean speed, m/s. */
  v: number;
  /** Mean HR, bpm. */
  hr: number;
  g: number;
};

export type EffortProfile = {
  best: Record<string, BestEffort>;
  segments: SteadySegment[];
};

type Sample = { d: number; hr: number | null; alt: number | null };

/**
 * Resamples records to 1 Hz blocks of continuous movement. Distance is
 * cumulative within each block. Gaps over MAX_GAP_S start a new block, so no
 * window spans a pause.
 */
export function toBlocks(records: FitRecord[]): Sample[][] {
  const rs = records.filter((r) => r.distanceM !== null).sort((a, b) => a.t - b.t);
  const blocks: Sample[][] = [];
  let block: Sample[] = [];
  let dist = 0;
  for (let i = 0; i < rs.length; i++) {
    const r = rs[i];
    const prev = rs[i - 1];
    if (!prev || r.t - prev.t > MAX_GAP_S) {
      if (block.length) blocks.push(block);
      block = [];
      dist = 0;
      block.push({ d: 0, hr: r.hr, alt: r.altitudeM });
      continue;
    }
    const dt = r.t - prev.t;
    if (dt <= 0) continue;
    let step = (r.distanceM as number) - (prev.distanceM as number);
    if (step < 0 || step / dt > MAX_SPEED_MPS) step = 0; // glitch: hold position
    // Fill each second between prev and r by linear interpolation.
    const last = block[block.length - 1];
    for (let s = 1; s <= Math.round(dt); s++) {
      const f = s / Math.round(dt);
      block.push({
        d: dist + step * f,
        hr: r.hr ?? last.hr,
        alt: r.altitudeM !== null && last.alt !== null ? last.alt + (r.altitudeM - last.alt) * f : r.altitudeM ?? last.alt,
      });
    }
    dist += step;
  }
  if (block.length) blocks.push(block);
  return blocks;
}

export function bestEfforts(blocks: Sample[][], durations: readonly number[] = EFFORT_DURATIONS): Record<string, BestEffort> {
  const out: Record<string, BestEffort> = {};
  for (const w of durations) {
    let best: BestEffort | null = null;
    for (const b of blocks) {
      if (b.length <= w) continue;
      // Prefix sums of HR for O(1) window averages.
      const hrSum: number[] = [0];
      const hrCount: number[] = [0];
      for (const s of b) {
        hrSum.push(hrSum[hrSum.length - 1] + (s.hr ?? 0));
        hrCount.push(hrCount[hrCount.length - 1] + (s.hr === null ? 0 : 1));
      }
      for (let i = 0; i + w < b.length; i++) {
        const d = b[i + w].d - b[i].d;
        if (best && d <= best.d) continue;
        const g = grade(b[i], b[i + w], d);
        if (Math.abs(g) > MAX_EFFORT_GRADE) continue;
        const n = hrCount[i + w] - hrCount[i];
        best = { d: round1(d), hr: n > w / 2 ? Math.round((hrSum[i + w] - hrSum[i]) / n) : null, g: round3(g) };
      }
    }
    if (best && best.d > 0) out[String(w)] = best;
  }
  return out;
}

export function steadySegments(blocks: Sample[][]): SteadySegment[] {
  const out: SteadySegment[] = [];
  let offset = 0; // elapsed moving time before this block
  for (const b of blocks) {
    for (let i = 0; i + SEGMENT_S < b.length; i += SEGMENT_S) {
      const start = offset + i;
      if (start < SEGMENT_SKIP_S || start > SEGMENT_MAX_START_S) continue;
      const seg = b.slice(i, i + SEGMENT_S + 1);
      if (seg.some((s) => s.hr === null)) continue;
      const d = seg[seg.length - 1].d - seg[0].d;
      const v = d / SEGMENT_S;
      if (v < SEGMENT_SPEED_RANGE[0] || v > SEGMENT_SPEED_RANGE[1]) continue;
      const g = grade(seg[0], seg[seg.length - 1], d);
      if (Math.abs(g) > SEGMENT_MAX_GRADE) continue;
      const speeds: number[] = [];
      for (let k = 0; k + 30 <= SEGMENT_S; k += 30) speeds.push((seg[k + 30].d - seg[k].d) / 30);
      if (cv(speeds) > SEGMENT_MAX_CV) continue;
      const hr = seg.reduce((a, s) => a + (s.hr as number), 0) / seg.length;
      out.push({ t: start, v: round3(v), hr: round1(hr), g: round3(g) });
    }
    offset += b.length;
  }
  return out;
}

export function effortProfile(records: FitRecord[]): EffortProfile {
  const blocks = toBlocks(records);
  return { best: bestEfforts(blocks), segments: steadySegments(blocks) };
}

function grade(a: Sample, b: Sample, d: number): number {
  if (a.alt === null || b.alt === null || d <= 0) return 0;
  return (b.alt - a.alt) / d;
}

function cv(xs: number[]): number {
  const m = xs.reduce((a, x) => a + x, 0) / xs.length;
  if (m <= 0) return Infinity;
  const sd = Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / xs.length);
  return sd / m;
}

const round1 = (x: number) => Math.round(x * 10) / 10;
const round3 = (x: number) => Math.round(x * 1000) / 1000;
