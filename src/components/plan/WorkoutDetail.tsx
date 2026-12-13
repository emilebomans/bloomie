import type { PlanZones, Workout } from "@/engine/plan/library.ts";
import { totals } from "@/engine/plan/library.ts";
import { blockLines } from "@/engine/plan/describe.ts";
import { fmtDuration, fmtKm } from "@/engine/shared/format.ts";

/** A workout's steps, exercises and totals. */
export function WorkoutSteps({ w, z, compact }: { w: Workout; z: PlanZones; compact?: boolean }) {
  const t = totals(w, z);
  return (
    <div className="workout">
      {!compact ? <p className="small">{w.summary}</p> : null}
      {w.blocks.length && !w.exercises ? (
        <ol className="steps">
          {blockLines(w.blocks, z, w.sport).map((l, i) => <li key={i}>{l}</li>)}
        </ol>
      ) : null}
      {w.exercises ? (
        <ul className="steps">{w.exercises.map((e) => <li key={e}>{e}</li>)}</ul>
      ) : null}
      {w.blocks.length ? (
        <p className="small muted" style={{ margin: 0 }}>
          About {fmtDuration(t.seconds)}{w.sport === "running" && t.metres ? `, ${fmtKm(t.metres)}` : w.sport === "swimming" && t.metres ? `, ${t.metres} m` : ""}, {t.tss} TSS{w.brick ? " · run straight off the bike" : ""}
        </p>
      ) : null}
    </div>
  );
}

export const FitLink = ({ session, wkey, label = "Download .FIT" }: { session?: number; wkey?: string; label?: string }) => (
  <a className="button quiet small-btn" href={session ? `/api/workout?session=${session}` : `/api/workout?key=${wkey}`} download>
    {label}
  </a>
);
