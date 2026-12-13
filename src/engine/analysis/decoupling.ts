// Aerobic decoupling (Pa:HR or Pw:HR): how much the output you get for each
// heartbeat falls from the first half of a steady session to the second.
//
// Efficiency factor EF = average speed (or power) ÷ average HR, per half.
// Decoupling = (EF₁ − EF₂) ÷ EF₁ × 100. Under 5% is the usual mark of a
// session your aerobic base handled well (Friel, The Cyclist's Training Bible;
// the same test is used for runners with pace). The first 10 minutes are left
// out so warm-up HR doesn't flatter the first half. Running uses grade-adjusted
// speed so a hilly second half doesn't read as fatigue.
import { clean, type Sample } from "./samples.ts";
import { flatFactor, gradients } from "./gap.ts";

export type Decoupling = {
  pct: number;
  ef1: number;
  ef2: number;
  /** Minutes analysed (after the warm-up cut). */
  minutes: number;
  basis: "pace" | "power";
  verdict: "steady" | "some drift" | "drifted";
};

export const DECOUPLING_MIN_SECONDS = 45 * 60;

export function decoupling(samples: Sample[], basis: "pace" | "power" = "pace", skipSeconds = 600): Decoupling | null {
  const s = clean(samples);
  if (s.length < 60) return null;
  const total = s[s.length - 1].t - s[0].t;
  if (total < DECOUPLING_MIN_SECONDS) return null;
  const g = basis === "pace" ? gradients(s) : [];
  const t0 = s[0].t + skipSeconds;
  const mid = t0 + (s[s.length - 1].t - t0) / 2;

  const half = [
    { out: 0, hr: 0, n: 0 },
    { out: 0, hr: 0, n: 0 },
  ];
  let hrSamples = 0;
  let counted = 0;
  for (let i = 1; i < s.length; i++) {
    const r = s[i];
    if (r.t < t0) continue;
    const dt = r.t - s[i - 1].t;
    if (dt <= 0 || dt > 10) continue;
    counted++;
    let out: number | null = null;
    if (basis === "power") out = r.powerW ?? null;
    else if (r.distanceM !== null && s[i - 1].distanceM !== null) {
      const v = (r.distanceM - s[i - 1].distanceM!) / dt;
      out = v >= 1.2 ? v * flatFactor(g[i] ?? 0) : null; // ignore stops and walking
    }
    if (out === null || r.hr === null || r.hr < 60) continue;
    hrSamples++;
    const h = half[r.t < mid ? 0 : 1];
    h.out += out * dt;
    h.hr += r.hr * dt;
    h.n += dt;
  }
  if (!counted || hrSamples / counted < 0.8 || half[0].n < 300 || half[1].n < 300) return null;
  const ef1 = half[0].out / half[0].hr;
  const ef2 = half[1].out / half[1].hr;
  const pct = ((ef1 - ef2) / ef1) * 100;
  return { pct, ef1, ef2, minutes: (half[0].n + half[1].n) / 60, basis, verdict: pct < 5 ? "steady" : pct < 8 ? "some drift" : "drifted" };
}
