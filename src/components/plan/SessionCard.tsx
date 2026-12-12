// One planned session: what to do, why the rules changed it, and the buttons.
import Link from "next/link";
import type { SessionRow } from "@/lib/data/plan.ts";
import { sessionWorkout } from "@/lib/data/plan.ts";
import type { PlanZones } from "@/engine/plan/library.ts";
import { phaseLabel } from "@/engine/plan/generator.ts";
import { COMPLIANCE_LABEL, type Match } from "@/engine/plan/compliance.ts";
import { fmtDuration } from "@/engine/shared/format.ts";
import { deleteSession, keepOriginal, setSessionStatus } from "@/app/plan/actions.ts";
import { FitLink, WorkoutSteps } from "./WorkoutDetail.tsx";
import { heatZones } from "@/engine/plan/heat.ts";
import type { DayHeat } from "@/lib/weather.ts";

const MORNING_RULES = ["illness", "pain", "recover", "trim"];

const SLOT = { am: "Morning", pm: "Afternoon", single: "" } as const;

export function SessionCard({ s, z: baseZ, match, back = "today", compact, heat }: { s: SessionRow; z: PlanZones; match?: Match; back?: "today" | "calendar"; compact?: boolean; heat?: DayHeat | null }) {
  const w = sessionWorkout(s);
  const hot = heat && heat.note && w?.sport === "running" && s.status === "planned" ? heat : null;
  const z = hot ? heatZones(baseZ, hot.slowdownPct) : baseZ;
  const changed = !!s.original && s.rule && s.rule !== "kept";
  return (
    <article className={`session t-${s.session_type}${s.status === "skipped" ? " skipped" : ""}`}>
      <div className="insight-meta">
        <span className={`dot-type t-${s.session_type}`} aria-hidden="true" />
        {SLOT[s.slot] ? <span>{SLOT[s.slot]}</span> : null}
        {s.phase ? <span>{phaseLabel(s.phase)} phase</span> : null}
        {s.created_by === "user" ? <span>Added by you</span> : null}
        {match?.activityId ? (
          <Link href={`/activity/${match.activityId}`}>{COMPLIANCE_LABEL[match.compliance]}{match.ratio ? `, ${Math.round(match.ratio * 100)}%` : ""}</Link>
        ) : null}
      </div>
      <h3>
        {s.title ?? w?.name ?? s.session_type}
        {s.status === "skipped" ? <span className="muted"> (skipped)</span> : null}
      </h3>
      {changed ? (
        <div className="rule-note" role="note">
          <strong>{MORNING_RULES.includes(s.rule ?? "") ? "Changed this morning." : "Changed."}</strong> {s.reason}
          {s.original?.title ? <span className="muted"> Planned: {s.original.title}.</span> : null}
        </div>
      ) : s.rule === "kept" && s.reason ? (
        <p className="small muted">{s.reason}</p>
      ) : null}
      {hot && !compact ? <p className="small heat-note">Hot at {String(hot.hour).padStart(2, "0")}:00: {hot.note}</p> : null}
      {w && !compact ? <WorkoutSteps w={w} z={z} compact /> : w ? <p className="small muted" style={{ margin: 0 }}>{s.planned_duration_s ? fmtDuration(s.planned_duration_s) : ""}{s.planned_tss ? `, ${Math.round(s.planned_tss)} TSS` : ""}</p> : null}
      {!compact ? (
        <div className="row" style={{ gap: 6, marginTop: 10 }}>
          {w && w.blocks.length && s.session_type !== "race" && s.session_type !== "rest" ? <FitLink session={s.id} /> : null}
          {changed ? (
            <form action={keepOriginal}>
              <input type="hidden" name="id" value={s.id} />
              <button type="submit" className="quiet small-btn">Keep the original</button>
            </form>
          ) : null}
          <form action={setSessionStatus}>
            <input type="hidden" name="id" value={s.id} />
            <input type="hidden" name="back" value={back} />
            <button type="submit" name="status" value={s.status === "skipped" ? "planned" : "skipped"} className="quiet small-btn">{s.status === "skipped" ? "Unskip" : "Skip"}</button>
          </form>
          {s.created_by === "user" ? (
            <form action={deleteSession}>
              <input type="hidden" name="id" value={s.id} />
              <input type="hidden" name="back" value={back} />
              <button type="submit" className="quiet small-btn">Remove</button>
            </form>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
