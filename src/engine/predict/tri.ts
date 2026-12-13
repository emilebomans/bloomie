// Triathlon finish predictions, leg by leg, adding up to a range.
//
//   Swim   CSS × a race factor (sprint 1.03, Olympic 1.05, 70.3 1.07, Ironman
//          1.10: longer races are swum further under CSS). ±4% with a CSS you
//          set, ±12% with the 2:00/100 m default.
//   Bike   with FTP: race power = FTP × IF (0.90, 0.85, 0.78, 0.70), turned into
//          speed on a flat course from P = ½ρ·CdA·v³ + Crr·m·g·v (ρ 1.2,
//          CdA 0.30 m², Crr 0.005, 84 kg with the bike), ±6%. Without FTP: your
//          recent outdoor ride speed × (1.05, 1.0, 0.95, 0.90), ±10%; with no
//          rides, 28 km/h ±15%.
//   Run    the run prediction for the distance (critical speed and Riegel)
//          slowed for running off the bike: your measured brick cost if there
//          are 2+ bricks, otherwise 4%, 6%, 10% or 18%.
//   T1+T2  3, 4, 6 or 10 min, ±30%.
// The range combines each leg's half-width as a root sum of squares: the legs'
// errors are independent, so they rarely all go the same way.
import { RACE_EST } from "../plan/triathlon.ts";
import type { Prediction } from "./race.ts";

export type TriKind = keyof typeof RACE_EST;
export type Leg = { leg: "swim" | "t1t2" | "bike" | "run"; seconds: number; halfWidth: number; detail: string };
export type TriPrediction = { kind: TriKind; seconds: number; low: number; high: number; legs: Leg[] };

const SWIM_F: Record<TriKind, number> = { tri_sprint: 1.03, tri_olympic: 1.05, tri_70_3: 1.07, tri_ironman: 1.1 };
const IF: Record<TriKind, number> = { tri_sprint: 0.9, tri_olympic: 0.85, tri_70_3: 0.78, tri_ironman: 0.7 };
const RIDE_F: Record<TriKind, number> = { tri_sprint: 1.05, tri_olympic: 1.0, tri_70_3: 0.95, tri_ironman: 0.9 };
const OFF_BIKE: Record<TriKind, number> = { tri_sprint: 0.04, tri_olympic: 0.06, tri_70_3: 0.1, tri_ironman: 0.18 };
const TRANS: Record<TriKind, number> = { tri_sprint: 180, tri_olympic: 240, tri_70_3: 360, tri_ironman: 600 };

/** Flat-road speed (m/s) at a power, by bisection. */
export function speedAtPower(watts: number, o = { rho: 1.2, cda: 0.3, crr: 0.005, kg: 84 }): number {
  const p = (v: number) => 0.5 * o.rho * o.cda * v ** 3 + o.crr * o.kg * 9.81 * v;
  let lo = 0;
  let hi = 25;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (p(mid) > watts) hi = mid;
    else lo = mid;
  }
  return (lo + hi) / 2;
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

export function predictTri(
  kind: TriKind,
  x: { cssSPer100: number | null; ftpW: number | null; rideSpeedMps: number | null; run: Prediction | null; offBikePct: number | null },
): TriPrediction | null {
  const L = RACE_EST[kind].legs;
  if (!x.run) return null;
  const legs: Leg[] = [];
  const css = x.cssSPer100 ?? 120;
  const swimPace = css * SWIM_F[kind];
  const swim = (L.swimM / 100) * swimPace;
  legs.push({ leg: "swim", seconds: swim, halfWidth: swim * (x.cssSPer100 ? 0.04 : 0.12), detail: `${mmss(swimPace)}/100 m from ${x.cssSPer100 ? `your CSS ${mmss(css)}` : "the 2:00 default CSS (set yours in Settings → Sports)"}` });
  legs.push({ leg: "t1t2", seconds: TRANS[kind], halfWidth: TRANS[kind] * 0.3, detail: "Both transitions" });
  let v: number;
  let w: number;
  let detail: string;
  if (x.ftpW) {
    const watts = x.ftpW * IF[kind];
    v = speedAtPower(watts);
    w = 0.06;
    detail = `${Math.round(watts)} W (${Math.round(IF[kind] * 100)}% of FTP ${Math.round(x.ftpW)} W) ≈ ${(v * 3.6).toFixed(1)} km/h on the flat`;
  } else if (x.rideSpeedMps) {
    v = x.rideSpeedMps * RIDE_F[kind];
    w = 0.1;
    detail = `${(v * 3.6).toFixed(1)} km/h from your recent outdoor rides (no FTP set)`;
  } else {
    v = 28 / 3.6;
    w = 0.15;
    detail = "28 km/h default: no FTP and no recent rides";
  }
  const bike = (L.bikeKm * 1000) / v;
  legs.push({ leg: "bike", seconds: bike, halfWidth: bike * w, detail });
  const off = x.offBikePct ?? OFF_BIKE[kind];
  const run = x.run.seconds * (1 + off);
  const runHalf = ((x.run.high - x.run.low) / 2) * (1 + off) + run * 0.03;
  legs.push({ leg: "run", seconds: run, halfWidth: runHalf, detail: `Fresh ${mmss(x.run.seconds / L.runKm)}/km, ${Math.round(off * 100)}% slower off the bike (${x.offBikePct !== null ? "your bricks" : "typical"})` });
  const total = legs.reduce((a, l) => a + l.seconds, 0);
  const hw = Math.sqrt(legs.reduce((a, l) => a + l.halfWidth ** 2, 0));
  return { kind, seconds: total, low: total - hw, high: total + hw, legs };
}
