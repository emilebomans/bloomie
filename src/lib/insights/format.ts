import { clock } from "./checks.ts";
import type { Fmt } from "./types.ts";

/** A measure's value as text: "6 h 46", "59 min", "84%", "5:37/km", "03:30". */
export function fmtMeasure(v: number | null | undefined, fmt: Fmt): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "–";
  switch (fmt) {
    case "h": {
      const m = Math.round(v * 60);
      return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`;
    }
    case "min":
      return `${Math.round(v)} min`;
    case "pct":
      return `${Math.round(v)}%`;
    case "dec1":
      return (Math.round(v * 10) / 10).toFixed(1);
    case "dec2":
      return v.toFixed(2);
    case "clock":
      return clock(v + 720); // minutes after noon
    case "pace": {
      const s = Math.round(v);
      return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}/km`;
    }
    default:
      return String(Math.round(v));
  }
}

/** A change between two values, signed, in the same unit. */
export function fmtChange(before: number, now: number, fmt: Fmt): string {
  const d = now - before;
  const sign = d > 0 ? "+" : d < 0 ? "−" : "±";
  const a = Math.abs(d);
  if (fmt === "h") return `${sign}${Math.round(a * 60)} min`;
  if (fmt === "pace") return `${sign}${Math.round(a)} s/km`;
  if (fmt === "clock") return `${sign}${Math.round(a)} min`;
  if (fmt === "pct") return `${sign}${Math.round(a)} pts`;
  return `${sign}${fmtMeasure(a, fmt === "min" ? "min" : fmt)}`;
}
