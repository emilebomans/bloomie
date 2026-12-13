import { isRepeat, stepSeconds, targetForSport, type Block, type PlanZones, type Step, type Workout } from "./library.ts";

type Sport = Workout["sport"];

export const paceText = (sPerKm: number) => `${Math.floor(sPerKm / 60)}:${String(Math.round(sPerKm % 60)).padStart(2, "0")}`;

function amount(s: Step, z: PlanZones, sport: Sport): string {
  if (s.metres !== undefined) return s.metres >= 1000 && sport !== "swimming" ? `${s.metres / 1000} km` : `${s.metres} m`;
  const sec = stepSeconds(s, z, sport);
  return sec >= 60 ? `${Math.round(sec / 60)} min` : `${sec} s`;
}

export function targetText(s: Step, z: PlanZones, sport: Sport = "running"): string {
  const t = targetForSport(s.zone, z, sport, s.metres !== undefined);
  if (t.kind === "hr") return `HR ${t.low}–${t.high}`;
  if (t.kind === "power") return `${t.low}–${t.high} W`;
  if (t.kind === "swim") return `${paceText(t.fast)}–${paceText(t.slow)}/100 m`;
  if (t.kind === "pace") return `${paceText(t.fast)}–${paceText(t.slow)}/km`;
  return "";
}

export function stepText(s: Step, z: PlanZones, sport: Sport = "running"): string {
  const t = targetText(s, z, sport);
  return `${amount(s, z, sport)} ${s.label.charAt(0).toLowerCase()}${s.label.slice(1)}${t ? `, ${t}` : ""}`;
}

/** One line per block: "5 × (6 min just under threshold, HR 170–179 + 1 min easy jog)". */
export function blockLines(blocks: Block[], z: PlanZones, sport: Sport = "running"): string[] {
  return blocks.map((b) => (isRepeat(b) ? `${b.repeat} × (${b.steps.map((s) => stepText(s, z, sport)).join(" + ")})` : stepText(b, z, sport)));
}
