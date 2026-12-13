// The race-day sheet (Sprint 15): a target, pacing for each leg, and a fueling
// plan per hour, on one printable page.
//
// Target: your goal time when it sits inside the prediction's range (or up to
// 3% faster than its fast end); otherwise the predicted time. Pacing is even,
// with the first kilometre 2% easier (even or slightly negative splits are
// what the fastest distance races are run on; going out fast costs more later).
//
// Heart-rate guides, as a share of run LTHR: 5K 100–106%, 10K 98–103%,
// half 94–99%, marathon 87–92% (first half under the middle of that band).
// On a triathlon the bike carries an HR cap and the run starts at the
// marathon-like band for 70.3 and Ironman.
//
// Fueling, from the consensus guidance:
//   Carbohydrate during exercise (Jeukendrup 2014, Sports Med 44 Suppl 1;
//   Thomas, Erdman & Burke 2016, ACSM/AND/DC position): under 45 min none
//   needed; 45–75 min a mouth rinse or a little; 1–2.5 h 30–60 g/h; over
//   2.5 h up to 90 g/h from glucose + fructose (practise it in training).
//   Fluid (ACSM 2007, Sawka et al.): roughly 0.4–0.8 L/h, to thirst, aiming
//   to lose no more than 2% of body mass; more in heat.
//   Sodium: about 300–600 mg/h when sweating a lot or racing over 2 h.
//   Before: 1–4 g/kg carbohydrate 1–4 h before; caffeine 3 mg/kg about 60 min
//   before if you use it (Guest et al. 2021, ISSN position: 3–6 mg/kg).
//   Carb loading 10–12 g/kg/day for 36–48 h before races over 90 min.
import type { Prediction } from "./race.ts";
import type { TriPrediction } from "./tri.ts";

export type SplitRow = { label: string; at: number /* seconds, cumulative */; pace: number /* s/km */ };
export type LegPlan = { leg: string; seconds: number; target: string; guide: string[]; splits: SplitRow[] };
export type FuelItem = { at: number /* min from the start */; what: string };
export type FuelPlan = { carbsPerHour: [number, number]; fluidPerHourMl: [number, number]; sodiumPerHourMg: [number, number] | null; before: string[]; during: FuelItem[]; notes: string[] };
export type RaceSheet = { name: string; date: string; kind: string; targetSeconds: number; targetSource: "goal" | "prediction"; range: [number, number] | null; legs: LegPlan[]; fuel: FuelPlan };

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

/** Goal when realistic, else the prediction. */
export function pickTarget(goal: number | null, low: number, high: number, mid: number): { seconds: number; source: "goal" | "prediction" } {
  if (goal && goal >= low * 0.97 && goal <= high * 1.1) return { seconds: goal, source: "goal" };
  return { seconds: mid, source: "prediction" };
}

/** Even pacing with an easier first kilometre; a split each km (each 5 km past 21 km). */
export function runSplits(distanceM: number, seconds: number): SplitRow[] {
  const km = distanceM / 1000;
  const avg = seconds / km;
  const first = Math.min(1, km);
  // First km 2% slower, the rest share the time it gives back.
  const firstPace = avg * 1.02;
  const restPace = km > 1 ? (seconds - firstPace * first) / (km - first) : firstPace;
  const step = km > 21.2 ? 5 : 1;
  const marks: number[] = [];
  for (let k = step; k < km - 0.05; k += step) marks.push(k);
  if (km > 21.2 && !marks.includes(21.0975) && km > 21.0975) marks.push(21.0975);
  marks.sort((a, b) => a - b);
  marks.push(km);
  return marks.map((k) => {
    const at = k <= 1 ? k * firstPace : firstPace + (k - 1) * restPace;
    const label = k === km ? "Finish" : Math.abs(k - 21.0975) < 0.01 ? "Half" : `${k} km`;
    return { label, at: Math.round(at), pace: Math.round(k <= 1 ? firstPace : restPace) };
  });
}

export function hrGuide(distanceM: number, lthr: number): string {
  const band = distanceM <= 6000 ? [1.0, 1.06] : distanceM <= 12000 ? [0.98, 1.03] : distanceM <= 25000 ? [0.94, 0.99] : [0.87, 0.92];
  const lo = Math.round(lthr * band[0]);
  const hi = Math.round(lthr * band[1]);
  return distanceM > 25000 ? `HR ${lo}–${hi}; first half under ${Math.round((lo + hi) / 2)}` : `HR ${lo}–${hi} once settled (heart rate lags in the first km)`;
}

export function fuelPlan(minutes: number, opts: { weightKg: number | null; tri: boolean; hot?: boolean }): FuelPlan {
  const kg = opts.weightKg;
  const carbs: [number, number] = minutes < 45 ? [0, 0] : minutes < 75 ? [0, 30] : minutes <= 150 ? [30, 60] : [60, 90];
  const fluid: [number, number] = minutes < 45 ? [0, 0] : opts.hot ? [600, 1000] : [400, 800];
  const sodium: [number, number] | null = minutes >= 120 || opts.hot ? [300, 600] : null;
  const before = [
    `Breakfast 2–4 h before: ${kg ? `${Math.round(kg)}–${Math.round(2 * kg)} g` : "1–2 g per kg"} carbohydrate, low in fibre and fat, foods you've raced on before.`,
    minutes >= 90 ? `Carb load for the 36–48 h before: about ${kg ? `${Math.round(10 * kg)} g` : "10 g per kg"} carbohydrate a day, training light.` : "No carb load needed: a normal carbohydrate-rich dinner the night before.",
    `Caffeine, if you use it: about ${kg ? `${Math.round(3 * kg)} mg` : "3 mg per kg"} some 60 min before the start.`,
    "Drink 5–7 ml per kg in the 2–4 h before; stop when your urine is pale.",
  ];
  const during: FuelItem[] = [];
  if (carbs[1] > 0) {
    const perHour = minutes <= 150 ? Math.round((carbs[0] + carbs[1]) / 2) : 75;
    const every = 20;
    const dose = Math.round((perHour * every) / 60);
    const start = opts.tri ? 10 : minutes > 75 ? 20 : 30;
    for (let m = start; m < minutes - 10; m += every) during.push({ at: m, what: `${dose} g carbohydrate (gel or drink)${fluid[1] ? ` with ${Math.round(((fluid[0] + fluid[1]) / 2) * (every / 60) / 10) * 10} ml` : ""}` });
  } else if (minutes >= 30) {
    during.push({ at: Math.round(minutes / 2), what: "Optional: rinse a sports drink round the mouth (no need to swallow)" });
  }
  const notes = [
    "Only use on race day what you have practised in training: guts adapt to carbohydrate over 2–3 weeks of practice.",
    carbs[1] >= 60 ? "Above 60 g an hour, use a glucose + fructose (or maltodextrin + fructose) product." : "",
    opts.tri ? "Take most of it on the bike, where it's easier to eat and drink; finish the last bottle before T2." : "",
    sodium ? "If you sweat heavily or salty, add sodium (electrolyte drink or tabs)." : "",
    "Drink to thirst; gaining weight during the race means too much fluid.",
  ].filter(Boolean);
  return { carbsPerHour: carbs, fluidPerHourMl: fluid, sodiumPerHourMg: sodium, before, during, notes };
}

export function runSheet(x: { name: string; date: string; distanceM: number; goal: number | null; p: Prediction; lthr: number; weightKg: number | null }): RaceSheet {
  const t = pickTarget(x.goal, x.p.low, x.p.high, x.p.seconds);
  const splits = runSplits(x.distanceM, t.seconds);
  const avg = t.seconds / (x.distanceM / 1000);
  return {
    name: x.name,
    date: x.date,
    kind: "run",
    targetSeconds: t.seconds,
    targetSource: t.source,
    range: [x.p.low, x.p.high],
    legs: [{
      leg: "Run",
      seconds: t.seconds,
      target: `${mmss(avg)}/km`,
      guide: [`First km at ${mmss(avg * 1.02)}/km, then ${mmss(splits.at(-1)!.pace)}/km`, hrGuide(x.distanceM, x.lthr), x.distanceM > 25000 ? "If HR is above the band before halfway, ease off: the second half is where the time is won." : "Hold back for the first third; race the last third."],
      splits,
    }],
    fuel: fuelPlan(t.seconds / 60, { weightKg: x.weightKg, tri: false }),
  };
}

export function triSheet(x: { name: string; date: string; goal: number | null; p: TriPrediction; legsKm: { swimM: number; bikeKm: number; runKm: number }; lthr: number; bikeLthr: number; ftpW: number | null; weightKg: number | null }): RaceSheet {
  const t = pickTarget(x.goal, x.p.low, x.p.high, x.p.seconds);
  const f = t.seconds / x.p.seconds;
  const leg = (k: string) => x.p.legs.find((l) => l.leg === k)!;
  const swim = leg("swim").seconds * f;
  const bike = leg("bike").seconds * f;
  const run = leg("run").seconds * f;
  const trans = leg("t1t2").seconds;
  const long = x.p.kind === "tri_70_3" || x.p.kind === "tri_ironman";
  const bikeKmh = x.legsKm.bikeKm / (bike / 3600);
  const bikeCap = Math.round(x.bikeLthr * (x.p.kind === "tri_ironman" ? 0.83 : x.p.kind === "tri_70_3" ? 0.87 : x.p.kind === "tri_olympic" ? 0.93 : 0.97));
  const ifr = { tri_sprint: 0.9, tri_olympic: 0.85, tri_70_3: 0.78, tri_ironman: 0.7 }[x.p.kind];
  const runPace = run / x.legsKm.runKm;
  const runM = x.legsKm.runKm * 1000;
  return {
    name: x.name,
    date: x.date,
    kind: x.p.kind,
    targetSeconds: t.seconds,
    targetSource: t.source,
    range: [x.p.low, x.p.high],
    legs: [
      { leg: "Swim", seconds: swim, target: `${mmss(swim / (x.legsKm.swimM / 100))}/100 m`, guide: ["Start controlled for the first 200 m, then settle onto the target", "Sight every 6–8 strokes"], splits: [] },
      { leg: "Transitions", seconds: trans, target: mmss(trans), guide: ["Lay out T1 and T2 the same way you practised"], splits: [] },
      {
        leg: "Bike",
        seconds: bike,
        target: x.ftpW ? `${Math.round(x.ftpW * ifr)} W (${Math.round(ifr * 100)}% FTP)` : `${bikeKmh.toFixed(1)} km/h`,
        guide: [`HR cap ${bikeCap}`, long ? "Keep the first 20 min below target; the run pays for an over-cooked bike" : "Build into it over the first 5 km", "Spin up the cadence in the last 2 km"],
        splits: [],
      },
      { leg: "Run", seconds: run, target: `${mmss(runPace)}/km`, guide: [hrGuide(long ? 42195 : runM, x.lthr), "The first km off the bike feels slow at the right pace: trust the watch"], splits: runSplits(runM, run) },
    ],
    fuel: fuelPlan(t.seconds / 60, { weightKg: x.weightKg, tri: true }),
  };
}
