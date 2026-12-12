// Planned against completed. Each planned session is matched to a completed
// activity of the same kind on the same day, and coloured by how close the
// duration came (or TSS, when both have it), the way TrainingPeaks does.
import { sportFamily } from "../shared/sports.ts";
import type { SessionType } from "./library.ts";

export type Compliance = "done" | "partial" | "off" | "missed" | "planned" | "skipped" | "rest";
export const COMPLIANCE_LABEL: Record<Compliance, string> = {
  done: "Done as planned (80 to 120%)",
  partial: "Partly (50 to 80% or 120 to 150%)",
  off: "Far off plan (under 50% or over 150%)",
  missed: "Missed",
  planned: "Planned",
  skipped: "Skipped",
  rest: "Rest",
};

export type PlannedLite = { id: number; date: string; type: SessionType; seconds: number | null; tss: number | null; status: string };
export type ActLite = { id: number; date: string; sport: string; seconds: number | null; tss: number | null };
export type Match = { compliance: Compliance; activityId: number | null; planId: number | null; ratio: number | null };

type Kind = "run" | "strength" | "cross" | "none";
const kindOfPlan = (t: SessionType): Kind =>
  t === "rest" ? "none" : t === "strength" || t === "core" ? "strength" : t === "cross" ? "cross" : "run";
function kindOfAct(sport: string): Kind {
  const f = sportFamily(sport);
  if (f === "run") return "run";
  if (f === "strength") return "strength";
  return "cross";
}

export function ratioToCompliance(r: number): Compliance {
  if (r >= 0.8 && r <= 1.2) return "done";
  if (r >= 0.5 && r <= 1.5) return "partial";
  return "off";
}

export function matchPlan(planned: PlannedLite[], acts: ActLite[], today: string) {
  const byPlan = new Map<number, Match>();
  const byAct = new Map<number, Match>();
  const used = new Set<number>();
  const sorted = [...planned].sort((a, b) => a.date.localeCompare(b.date) || (b.seconds ?? 0) - (a.seconds ?? 0));
  for (const p of sorted) {
    const k = kindOfPlan(p.type);
    if (k === "none") {
      byPlan.set(p.id, { compliance: "rest", activityId: null, planId: p.id, ratio: null });
      continue;
    }
    const candidates = acts.filter((a) => a.date === p.date && !used.has(a.id) && kindOfAct(a.sport) === k);
    // Closest in duration.
    candidates.sort((a, b) => Math.abs((a.seconds ?? 0) - (p.seconds ?? 0)) - Math.abs((b.seconds ?? 0) - (p.seconds ?? 0)));
    const a = candidates[0];
    if (!a) {
      const c: Compliance = p.status === "skipped" ? "skipped" : p.date < today ? "missed" : "planned";
      byPlan.set(p.id, { compliance: c, activityId: null, planId: p.id, ratio: null });
      continue;
    }
    used.add(a.id);
    const useTss = (p.tss ?? 0) > 0 && (a.tss ?? 0) > 0 && p.type !== "strength" && p.type !== "core";
    const ratio = useTss ? (a.tss as number) / (p.tss as number) : p.seconds ? (a.seconds ?? 0) / p.seconds : 1;
    const m: Match = { compliance: ratioToCompliance(ratio), activityId: a.id, planId: p.id, ratio };
    byPlan.set(p.id, m);
    byAct.set(a.id, m);
  }
  return { byPlan, byAct };
}
