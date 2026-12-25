// Reads Garmin's original activity file: a ZIP holding one .FIT file.
// Laps are what Bloomie needs for interval analysis and TSS.

import { unzipSync } from "fflate";
import { Decoder, Stream } from "@garmin/fitsdk";
import { categoryLabel, normCategory, type StrengthSet } from "../../engine/analysis/strength.ts";
import { sensorFrom, type HrSensor } from "../../engine/analysis/hr-check.ts";
import { rightShare, type DynLap, type DynRecord } from "../../engine/analysis/dynamics.ts";

export type ParsedLap = {
  lap_index: number;
  start_time: string | null;
  duration_s: number | null;
  distance_m: number | null;
  avg_hr: number | null;
  max_hr: number | null;
  avg_speed_mps: number | null;
  intensity: string | null;
};

export function extractFit(zipBytes: Uint8Array): Uint8Array | null {
  // Some files arrive as a bare .FIT rather than a ZIP: a FIT header has ".FIT" at bytes 8 to 11.
  if (String.fromCharCode(...zipBytes.slice(8, 12)) === ".FIT") return zipBytes;
  const files = unzipSync(zipBytes);
  const name = Object.keys(files).find((n) => n.toLowerCase().endsWith(".fit"));
  return name ? files[name] : null;
}

/** One sample from the file's record messages, usually one per second. */
export type FitRecord = {
  /** Unix time, seconds. */
  t: number;
  distanceM: number | null;
  speedMps: number | null;
  hr: number | null;
  altitudeM: number | null;
  powerW?: number | null;
};

function decode(fitBytes: Uint8Array): Record<string, Record<string, unknown>[]> {
  const decoder = new Decoder(Stream.fromByteArray(Array.from(fitBytes)));
  if (!decoder.isFIT()) return {};
  return decoder.read().messages ?? {};
}

export function parseLaps(fitBytes: Uint8Array): ParsedLap[] {
  return lapsFrom(decode(fitBytes));
}

export type FitDynamics = { records: DynRecord[]; laps: DynLap[]; swim: { lengths: number; strokesPerLen: number | null } | null; hrSensor: HrSensor };

/** Laps, second-by-second records, strength sets and dynamics (Sprint 17) from one decode. */
export function parseFit(fitBytes: Uint8Array): { laps: ParsedLap[]; records: FitRecord[]; sets: StrengthSet[]; dyn: FitDynamics } {
  const messages = decode(fitBytes);
  return { laps: lapsFrom(messages), records: recordsFrom(messages), sets: setsFrom(messages), dyn: dynamicsFrom(messages) };
}

/** Running dynamics, cycling cadence and pedal balance, temperature, lap averages and pool lengths. */
export function dynamicsFrom(messages: Record<string, Record<string, unknown>[]>): FitDynamics {
  const sport = String((messages.sessionMesgs ?? [])[0]?.sport ?? "");
  const running = sport === "running" || sport === "walking" || sport === "hiking";
  const cyc = sport === "cycling";
  const records: DynRecord[] = (messages.recordMesgs ?? [])
    .filter((r) => r.timestamp instanceof Date)
    .map((r) => {
      // FIT running cadence counts one foot: steps a minute is twice it, plus the fraction.
      const c = num(r.cadence);
      const frac = num(r.fractionalCadence) ?? 0;
      return {
        t: (r.timestamp as Date).getTime() / 1000,
        speedMps: num(r.enhancedSpeed) ?? num(r.speed),
        hr: num(r.heartRate),
        cadenceSpm: running && c !== null ? (c + frac) * 2 : null,
        bikeRpm: cyc ? c : null,
        gctMs: num(r.stanceTime),
        gctBalance: num(r.stanceTimeBalance),
        voMm: num(r.verticalOscillation),
        vratio: num(r.verticalRatio),
        stepMm: num(r.stepLength),
        powerW: num(r.power),
        rightPct: rightShare(r.leftRightBalance),
        tempC: num(r.temperature),
      };
    });
  const laps: DynLap[] = (messages.lapMesgs ?? []).map((l, i) => {
    const rc = num(l.avgRunningCadence) ?? (running ? num(l.avgCadence) : null);
    const fr = num(l.avgFractionalCadence) ?? 0;
    const vo = num(l.avgVerticalOscillation);
    const step = num(l.avgStepLength);
    return {
      lap: i,
      durationS: num(l.totalTimerTime) ?? num(l.totalElapsedTime),
      speedMps: num(l.enhancedAvgSpeed) ?? num(l.avgSpeed),
      cadenceSpm: rc !== null ? Math.round((rc + fr) * 2 * 10) / 10 : null,
      gctMs: num(l.avgStanceTime),
      voCm: vo !== null ? Math.round(vo) / 10 : null,
      strideM: step !== null ? Math.round(step / 10) / 100 : null,
      vratioPct: num(l.avgVerticalRatio),
      powerW: num(l.avgPower),
    };
  });
  const lengths = (messages.lengthMesgs ?? []).filter((x) => x.lengthType === "active");
  const strokes = lengths.map((x) => num(x.totalStrokes)).filter((x): x is number => x !== null);
  const swim = lengths.length ? { lengths: lengths.length, strokesPerLen: strokes.length ? strokes.reduce((a, b) => a + b, 0) / strokes.length : null } : null;
  return { records, laps, swim, hrSensor: sensorFrom(messages.deviceInfoMesgs ?? []) };
}

/** Strength sets as the watch logged them (set messages), named from the file's exercise titles where present. */
export function setsFrom(messages: Record<string, Record<string, unknown>[]>): StrengthSet[] {
  const titles = new Map<string, string>();
  for (const t of messages.exerciseTitleMesgs ?? []) {
    const name = typeof t.wktStepName === "string" ? t.wktStepName : null;
    const cat = typeof t.exerciseCategory === "string" ? t.exerciseCategory : null;
    if (name && cat) titles.set(`${cat}:${num(t.exerciseName) ?? ""}`, name);
  }
  return (messages.setMesgs ?? []).map((m, i) => {
    const raw = Array.isArray(m.category) ? m.category[0] : m.category;
    const cat = typeof raw === "string" && raw !== "unknown" ? raw : null;
    const sub = Array.isArray(m.categorySubtype) ? num(m.categorySubtype[0]) : num(m.categorySubtype);
    const kind = m.setType === "rest" ? "rest" : "active";
    const weight = num(m.weight);
    return {
      order: i + 1,
      exercise: kind === "rest" ? "Rest" : (cat && titles.get(`${cat}:${sub ?? ""}`)) || categoryLabel(cat),
      category: normCategory(cat),
      reps: kind === "rest" ? null : num(m.repetitions),
      kg: weight && weight > 0 ? Math.round(weight * 10) / 10 : null,
      seconds: num(m.duration),
      kind,
    } satisfies StrengthSet;
  });
}

function recordsFrom(messages: Record<string, Record<string, unknown>[]>): FitRecord[] {
  return (messages.recordMesgs ?? [])
    .filter((r) => r.timestamp instanceof Date)
    .map((r) => ({
      t: (r.timestamp as Date).getTime() / 1000,
      distanceM: num(r.distance),
      speedMps: num(r.enhancedSpeed) ?? num(r.speed),
      hr: num(r.heartRate),
      altitudeM: num(r.enhancedAltitude) ?? num(r.altitude),
      powerW: num(r.power),
    }));
}

function lapsFrom(messages: Record<string, Record<string, unknown>[]>): ParsedLap[] {
  const laps: Record<string, unknown>[] = messages.lapMesgs ?? [];
  return laps.map((l, i) => ({
    lap_index: i,
    start_time: l.startTime instanceof Date ? l.startTime.toISOString() : null,
    duration_s: num(l.totalTimerTime) ?? num(l.totalElapsedTime),
    distance_m: num(l.totalDistance),
    avg_hr: num(l.avgHeartRate),
    max_hr: num(l.maxHeartRate),
    avg_speed_mps: num(l.enhancedAvgSpeed) ?? num(l.avgSpeed),
    intensity: typeof l.intensity === "string" ? l.intensity : null,
  }));
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
