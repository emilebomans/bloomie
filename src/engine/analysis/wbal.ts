// W′ balance: how much of your reserve above critical power (or critical
// speed) is left, second by second.
//
// Differential form of the Skiba model (Skiba, Fulford, Clarke & Skiba 2015,
// Eur J Appl Physiol 115:703–13):
//   above CP:  W′bal falls by (P − CP) · dt
//   below CP:  W′bal recovers by (W′ − W′bal) · (CP − P) / W′ · dt
// The same model works for running with critical speed CS (m/s) and D′
// (metres) in place of CP and W′ (Skiba et al. 2012 used it for both).
import { clean, rolling, windowSpeed, type Sample } from "./samples.ts";

export type WbalResult = {
  basis: "speed" | "power";
  /** CP in W or CS in m/s; W′ in J or D′ in m. */
  cp: number;
  wPrime: number;
  /** Lowest balance, as a share of the full reserve (0–1). */
  minFraction: number;
  /** Seconds from the start when the low point came. */
  minAtS: number;
  /** Seconds spent above CP or CS. */
  secondsAbove: number;
  /** Balance as a share of W′, about one point every 10 s, for a chart. */
  series: { s: number; f: number }[];
};

export function wPrimeBalance(samples: Sample[], cp: number, wPrime: number, basis: "speed" | "power"): WbalResult | null {
  const s = clean(samples);
  if (s.length < 30 || !(cp > 0) || !(wPrime > 0)) return null;
  const x = basis === "power" ? rolling(s, s.map((r) => r.powerW ?? null), 3) : windowSpeed(s, 5);
  if (x.filter((v) => v !== null).length < s.length * 0.5) return null;
  const t0 = s[0].t;
  let w = wPrime;
  let min = wPrime;
  let minAt = 0;
  let above = 0;
  const series: { s: number; f: number }[] = [];
  let nextPoint = 0;
  for (let i = 1; i < s.length; i++) {
    const dt = Math.min(5, s[i].t - s[i - 1].t);
    const p = x[i] ?? 0;
    if (p > cp) {
      w -= (p - cp) * dt;
      above += dt;
    } else {
      w += ((wPrime - w) * (cp - p) * dt) / wPrime;
    }
    if (w < min) {
      min = w;
      minAt = s[i].t - t0;
    }
    if (s[i].t - t0 >= nextPoint) {
      series.push({ s: s[i].t - t0, f: w / wPrime });
      nextPoint += 10;
    }
  }
  return { basis, cp, wPrime, minFraction: min / wPrime, minAtS: minAt, secondsAbove: above, series };
}

/** Typical reserves when none has been estimated: D′ for runners and W′ for cyclists. */
export const DEFAULT_D_PRIME_M = 200;
export const DEFAULT_W_PRIME_J = 20000;
