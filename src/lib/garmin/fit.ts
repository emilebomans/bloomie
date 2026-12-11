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

export function parseLaps(fitBytes: Uint8Array): ParsedLap[] {
  const decoder = new Decoder(Stream.fromByteArray(Array.from(fitBytes)));
  if (!decoder.isFIT()) return [];
  const { messages } = decoder.read();
  const laps: Record<string, unknown>[] = messages?.lapMesgs ?? [];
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
