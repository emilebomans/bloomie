// Sprint 18: what to eat today, from the training.
//
// Targets lead with training load and body weight (sport-nutrition
// guidelines: Thomas, Erdman & Burke 2016, ACSM/AND/DC position; Jeukendrup
// 2014 for carbs during exercise; Jäger et al. 2017 ISSN on protein), with
// Garmin's calories only as a cross-check, since watch calorie estimates are
// rough. Starting values; Bloomie is not a dietitian.

export type DayKind = "rest" | "easy" | "moderate" | "hard";
export const DAY_LABEL: Record<DayKind, string> = { rest: "Rest day", easy: "Easy day", moderate: "Moderate day", hard: "Long or hard day" };

/** Carbohydrate, g per kg body weight per day: range and the value aimed at. */
export const CARBS_G_KG: Record<DayKind, { low: number; high: number; aim: number }> = {
  rest: { low: 3, high: 5, aim: 3.5 },
  easy: { low: 3, high: 5, aim: 4.5 },
  moderate: { low: 5, high: 7, aim: 6 },
  hard: { low: 6, high: 10, aim: 7.5 },
};
export const PROTEIN_G_KG = 1.6;
export const FAT_G_KG = 1.0;
export const MEALS_FOR_PROTEIN = 4;

export type DaySession = {
  title: string;
  type: string;
  /** Minutes from midnight, local. */
  startMin: number;
  minutes: number;
  tss: number | null;
  done: boolean;
};

export type TargetInput = {
  weightKg: number;
  sessions: DaySession[];
  tomorrow: DaySession[];
  steps: number | null;
  /** Garmin's total calories for the day so far or yesterday, a cross-check only. */
  garminKcal: number | null;
  /** Air temperature at the training hour, °C. */
  tempC: number | null;
};

export type Targets = {
  kind: DayKind;
  why: string;
  carbs: { g: number; low: number; high: number; perKg: number };
  protein: { g: number; perMeal: number };
  fat: { g: number };
  kcal: number;
  garminKcal: number | null;
  fluidsL: number;
  heat: boolean;
  tomorrowKind: DayKind;
};

const QUALITY = ["threshold", "hard", "race"];

/** How hard the day is, from its sessions: quality, long (90 min+) or 100+ TSS is hard. */
export function dayKind(sessions: DaySession[]): DayKind {
  const real = sessions.filter((s) => s.type !== "rest");
  if (!real.length) return "rest";
  const minutes = real.reduce((a, s) => a + s.minutes, 0);
  const tss = real.reduce((a, s) => a + (s.tss ?? s.minutes * 0.8), 0);
  if (real.some((s) => QUALITY.includes(s.type) || s.type === "long") || minutes >= 90 || tss >= 100) return "hard";
  if (minutes >= 60 || tss >= 50) return "moderate";
  return "easy";
}

const r5 = (v: number) => Math.round(v / 5) * 5;

export function dayTargets(i: TargetInput): Targets {
  const kind = dayKind(i.sessions);
  const real = i.sessions.filter((s) => s.type !== "rest");
  const minutes = real.reduce((a, s) => a + s.minutes, 0);
  const band = CARBS_G_KG[kind];
  let perKg = band.aim;
  // Very long days sit at the top of the range.
  if (kind === "hard" && minutes >= 150) perKg = 9;
  // A big walking day counts a little (15,000 steps is roughly an extra easy hour).
  if (i.steps !== null && i.steps >= 15000) perKg += 0.5;
  // Tomorrow long or hard: top up today, mostly in the evening meal.
  const tomorrowKind = dayKind(i.tomorrow);
  if (tomorrowKind === "hard" && kind !== "hard") perKg += 0.5;
  perKg = Math.min(band.high + 0.5, perKg);
  const carbs = r5(perKg * i.weightKg);
  const protein = r5(PROTEIN_G_KG * i.weightKg);
  const fat = r5(FAT_G_KG * i.weightKg);
  const heat = i.tempC !== null && i.tempC >= 22;
  // About 35 ml/kg a day, plus 0.6 L each training hour, plus 0.25 L an hour in heat.
  const fluids = (35 * i.weightKg) / 1000 + (minutes / 60) * (0.6 + (heat ? 0.25 : 0));
  const why = real.length
    ? `${real.map((s) => s.title).join(" + ")}, ${Math.round(minutes)} min${real.some((s) => s.tss) ? `, ${Math.round(real.reduce((a, s) => a + (s.tss ?? 0), 0))} TSS` : ""}`
    : "No training planned";
  return {
    kind,
    why,
    carbs: { g: carbs, low: r5(band.low * i.weightKg), high: r5(band.high * i.weightKg), perKg: Math.round(perKg * 10) / 10 },
    protein: { g: protein, perMeal: r5(protein / MEALS_FOR_PROTEIN) },
    fat: { g: fat },
    kcal: Math.round((carbs * 4 + protein * 4 + fat * 9) / 10) * 10,
    garminKcal: i.garminKcal,
    fluidsL: Math.round(fluids * 10) / 10,
    heat,
    tomorrowKind,
  };
}

/** Carbs during a session: none under 75 min, 30–60 g an hour after, up to 90 g an hour past 2.5 h. */
export function duringCarbs(minutes: number): { perHour: [number, number]; total: number } | null {
  if (minutes < 75) return null;
  const per: [number, number] = minutes >= 150 ? [60, 90] : [30, 60];
  return { perHour: per, total: r5(((per[0] + per[1]) / 2) * (minutes / 60)) };
}

// ---------- low energy ----------

export type EnergyDay = { date: string; weightKg: number | null; ctl: number | null; hrvLow: boolean };

/**
 * Not eating enough for the training: weight falling over two weeks while
 * fitness climbs and HRV sits low. A prompt to eat more, not a diagnosis.
 */
export function lowEnergy(days: EnergyDay[]): { flag: boolean; detail: string } | null {
  const w = days.filter((d) => d.weightKg !== null);
  if (w.length < 4) return null;
  const firstW = avgOf(w.slice(0, 3).map((d) => d.weightKg as number));
  const lastW = avgOf(w.slice(-3).map((d) => d.weightKg as number));
  const ctl = days.filter((d) => d.ctl !== null);
  const ctlRise = ctl.length >= 2 ? (ctl[ctl.length - 1].ctl as number) - (ctl[0].ctl as number) : 0;
  const lowHrv = days.slice(-7).filter((d) => d.hrvLow).length;
  const drop = Math.round((firstW - lastW) * 10) / 10;
  const flag = drop >= 0.8 && ctlRise >= 2 && lowHrv >= 3;
  return { flag, detail: `Weight ${drop >= 0 ? "down" : "up"} ${Math.abs(drop)} kg over two weeks, fitness ${ctlRise >= 0 ? "+" : ""}${Math.round(ctlRise)}, HRV low ${lowHrv} of the last 7 days.` };
}

const avgOf = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
