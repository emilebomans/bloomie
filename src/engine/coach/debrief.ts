// After a session: the one question worth asking, how it compares with your
// recent similar ones, and turning a short typed answer into log fields. Pure.
import { BODY_PARTS, type BodyPart, type BodySpot } from "../plan/adapt.ts";
import { median } from "../analysis/samples.ts";
import { paceStr } from "../analysis/easy-audit.ts";

export type Past = { date: string; durationS: number | null; speedMps: number | null; hr: number | null };

/** Against the median of up to 5 similar sessions (same sport, length within 30%). Runs are compared on pace and heart rate. */
export function compare(a: Past, past: Past[], isRun: boolean): string | null {
  const like = past
    .filter((p) => p.date < a.date && p.durationS && a.durationS && p.durationS >= a.durationS * 0.7 && p.durationS <= a.durationS * 1.3)
    .sort((x, y) => y.date.localeCompare(x.date))
    .slice(0, 5);
  if (like.length < 2) return null;
  const hr = median(like.flatMap((p) => (p.hr ? [p.hr] : [])));
  const pace = isRun ? median(like.flatMap((p) => (p.speedMps ? [1000 / p.speedMps] : []))) : null;
  const bits: string[] = [];
  if (pace && a.speedMps) {
    const d = Math.round(1000 / a.speedMps - pace);
    bits.push(Math.abs(d) < 5 ? `the same pace (${paceStr(1000 / a.speedMps)})` : `${Math.abs(d)} s/km ${d < 0 ? "faster" : "slower"} (${paceStr(1000 / a.speedMps)} against ${paceStr(pace)})`);
  }
  if (hr && a.hr) {
    const d = Math.round(a.hr - hr);
    bits.push(Math.abs(d) < 3 ? `the same heart rate (${Math.round(a.hr)})` : `${Math.abs(d)} bpm ${d > 0 ? "higher" : "lower"} (${Math.round(a.hr)} against ${Math.round(hr)})`);
  }
  return bits.length ? `Against your last ${like.length} similar sessions: ${bits.join(", ")}.` : null;
}

/** One question, chosen by what would change something: the sensor when heart rate looks off, else how it felt. */
export function question(x: { isRun: boolean; hr: number | null; lt1: number; sensorKnown: boolean }): string {
  if (x.isRun && x.hr && x.hr > x.lt1 && !x.sensorKnown) return `Average heart rate was ${Math.round(x.hr)}, over your easy ceiling of ${x.lt1}. How hard did it feel (1 to 10), and was that the wrist sensor or a chest strap?`;
  return "How hard did it feel (1 to 10), and did anything hurt?";
}

export type Answer = { rpe: number | null; feel: number | null; sore: BodySpot | null; ill: boolean; sensor: "wrist" | "strap" | null };
export const EMPTY: Answer = { rpe: null, feel: null, sore: null, ill: false, sensor: null };
const int = (v: unknown, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? Math.round(v) : null);

/** Only known fields in range survive, whatever a model returns. */
export function cleanAnswer(j: unknown): Answer {
  if (!j || typeof j !== "object") return { ...EMPTY };
  const o = j as Record<string, unknown>;
  const s = o.sore && typeof o.sore === "object" ? (o.sore as Record<string, unknown>) : null;
  const part = s && BODY_PARTS.some((b) => b.key === s.part) ? (s.part as BodyPart) : null;
  return {
    rpe: int(o.rpe, 1, 10),
    feel: int(o.feel, 1, 5),
    sore: part ? { part, side: s!.side === "left" || s!.side === "right" ? s!.side : "both", severity: int(s!.severity, 1, 5) ?? 2, trend: "same" } : null,
    ill: o.ill === true,
    sensor: o.sensor === "wrist" || o.sensor === "strap" ? o.sensor : null,
  };
}

/** Reads the plain cases without a model: "7", "6/10, wrist", "rpe 5 strap". Null when there is more to it. */
export function readSimple(text: string): Answer | null {
  const t = text.trim().toLowerCase();
  const m = /^(?:rpe\s*)?(10|[1-9])(?:\s*(?:\/|of|out of)\s*10)?(?:[\s,.;]+(?:a\s+|the\s+)?(wrist|watch|(?:chest\s*)?strap)(?:\s+sensor)?)?[.!]?$/.exec(t);
  if (!m) return null;
  return { ...EMPTY, rpe: Number(m[1]), sensor: m[2] ? (m[2].includes("strap") ? "strap" : "wrist") : null };
}

export const SENSOR_TAG = { wrist: "hr:wrist", strap: "hr:strap" } as const;
export const withSensorTag = (tags: string[], s: Answer["sensor"]) => (s ? [...tags.filter((t) => !t.startsWith("hr:")), SENSOR_TAG[s]] : tags);
