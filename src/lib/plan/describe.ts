import { isRepeat, stepSeconds, targetFor, type Block, type PlanZones, type Step } from "./library.ts";

export const paceText = (sPerKm: number) => `${Math.floor(sPerKm / 60)}:${String(Math.round(sPerKm % 60)).padStart(2, "0")}`;

function amount(s: Step, z: PlanZones): string {
  if (s.metres !== undefined) return s.metres >= 1000 ? `${s.metres / 1000} km` : `${s.metres} m`;
  const sec = stepSeconds(s, z);
  return sec >= 60 ? `${Math.round(sec / 60)} min` : `${sec} s`;
}

export function targetText(s: Step, z: PlanZones): string {
  const t = targetFor(s.zone, z, s.metres !== undefined);
  if (t.kind === "hr") return `HR ${t.low}–${t.high}`;
  if (t.kind === "pace") return `${paceText(t.fast)}–${paceText(t.slow)}/km`;
  return "";
}

export function stepText(s: Step, z: PlanZones): string {
  const t = targetText(s, z);
  return `${amount(s, z)} ${s.label.charAt(0).toLowerCase()}${s.label.slice(1)}${t ? `, ${t}` : ""}`;
}

/** One line per block: "5 × (6 min just under threshold, HR 170–179 + 1 min easy jog)". */
export function blockLines(blocks: Block[], z: PlanZones): string[] {
  return blocks.map((b) => (isRepeat(b) ? `${b.repeat} × (${b.steps.map((s) => stepText(s, z)).join(" + ")})` : stepText(b, z)));
}
