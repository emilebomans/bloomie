// Three versions of a key session for Today:
//   Productive  matched to your current level in that zone
//   Stretch     one level up, for a good day (not offered on a red morning)
//   Recovery    on a red morning: easy running for the same time
//   Maintenance otherwise: two levels down, the stimulus kept with less fatigue
import { easyRun, totals, type PlanZones, type Workout } from "./library.ts";
import { atLevel, workoutLevel, ZONE_LABEL } from "./levels.ts";
import type { Levels } from "./progression.ts";

export type VariantKind = "productive" | "stretch" | "recovery" | "maintenance";
export const VARIANT_LABEL: Record<VariantKind, string> = { productive: "Productive", stretch: "Stretch", recovery: "Recovery", maintenance: "Maintenance" };

export type Variant = { kind: VariantKind; workout: Workout; level: number | null; minutes: number; tss: number; reason: string; advised: boolean };

export function variantsFor(w: Workout, levels: Levels, z: PlanZones, readiness: "green" | "amber" | "red" | null): Variant[] {
  const cur = workoutLevel(w, z);
  if (!cur) return [];
  const L = levels[cur.zone].level;
  const name = ZONE_LABEL[cur.zone].toLowerCase();
  const mk = (kind: VariantKind, wk: Workout, reason: string, advised = true): Variant => {
    const t = totals(wk, z);
    return { kind, workout: wk, level: workoutLevel(wk, z)?.level ?? null, minutes: Math.round(t.seconds / 60), tss: t.tss, reason, advised };
  };
  const out: Variant[] = [];
  const prod = atLevel(w, L, z);
  out.push(mk("productive", prod, `Matches your ${name} level, ${L.toFixed(1)}.`, readiness !== "red"));
  const up = atLevel(w, Math.min(10, L + 1), z);
  if (up.key !== prod.key && readiness !== "red") {
    out.push(mk("stretch", up, readiness === "amber" ? "One level up. Readiness is amber today, so keep this for a better day." : "One level up, for a day you feel good. All reps on target moves your level up.", readiness === "green" || readiness === null));
  }
  if (readiness === "red") {
    const min = Math.max(30, Math.min(50, Math.round(totals(w, z).seconds / 60 / 5) * 5));
    out.push(mk("recovery", easyRun(min), "Readiness is red this morning: easy running only, under LT1.", true));
  } else {
    const down = atLevel(w, Math.max(1, L - 2), z);
    if (down.key !== prod.key) out.push(mk("maintenance", down, "Two levels down: keeps the stimulus with less fatigue, for a busy or tired day.", true));
  }
  return out;
}
