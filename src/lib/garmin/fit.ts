// Reads Garmin's original activity file: a ZIP holding one .FIT file.
// Laps are what Bloomie needs for interval analysis and TSS.

import { unzipSync } from "fflate";
import { Decoder, Stream } from "@garmin/fitsdk";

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
};

function decode(fitBytes: Uint8Array): Record<string, Record<string, unknown>[]> {
  const decoder = new Decoder(Stream.fromByteArray(Array.from(fitBytes)));
  if (!decoder.isFIT()) return {};
  return decoder.read().messages ?? {};
}

export function parseLaps(fitBytes: Uint8Array): ParsedLap[] {
  return lapsFrom(decode(fitBytes));
}

/** Laps and second-by-second records from one decode. */
export function parseFit(fitBytes: Uint8Array): { laps: ParsedLap[]; records: FitRecord[] } {
  const messages = decode(fitBytes);
  return { laps: lapsFrom(messages), records: recordsFrom(messages) };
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
