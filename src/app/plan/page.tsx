// Plan → To do: this week's sessions as a checklist (done, partly, missed,
// skipped, moved), each with its reason and .FIT, then next week.
import Link from "next/link";
import { createClient } from "@/lib/supabase/server.ts";
import { addDays, daysBetween, todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { fmtDayShort, fmtDuration, mondayOf } from "@/engine/shared/format.ts";
import { activePlan, loadSessions, sessionWorkout, type SessionRow } from "@/lib/data/plan.ts";
import { matchPlan, type Compliance, type Match } from "@/engine/plan/compliance.ts";
import { phaseLabel, type PlanWeek } from "@/engine/plan/generator.ts";
import { FitLink } from "@/components/plan/WorkoutDetail.tsx";
import { loadEvents } from "@/lib/data/plan-view.ts";
import { setSessionStatus } from "./actions.ts";

export const dynamic = "force-dynamic";

const STATE: Record<Compliance | "moved", { label: string; mark: string }> = {
  done: { label: "Done", mark: "✓" },
  partial: { label: "Partly done", mark: "◐" },
  off: { label: "Done, far off plan", mark: "◐" },
  missed: { label: "Missed", mark: "✕" },
  skipped: { label: "Skipped", mark: "–" },
  planned: { label: "To do", mark: "○" },
  rest: { label: "Rest", mark: "·" },
  moved: { label: "Moved", mark: "→" },
};

export default async function TodoPage() {
  const today = todayIso(TIME_ZONE);
  const mon = mondayOf(today);
  const db = await createClient();
  const [plan, events, sessions, acts] = await Promise.all([
    activePlan(db),
    loadEvents(db, today),
    loadSessions(db, mon, addDays(mon, 13)),
    db.from("activities").select("id, local_date, sport, duration_s, tss").gte("local_date", mon).lte("local_date", today),
  ]);
  const mine = sessions.filter((s) => (plan && s.plan_id === plan.id) || s.created_by === "user" || s.created_by === "chat");
  const { byPlan } = matchPlan(
    mine.map((s) => ({ id: s.id, date: s.date, type: s.session_type, seconds: s.planned_duration_s, tss: s.planned_tss, status: s.status })),
    ((acts.data ?? []) as { id: number; local_date: string; sport: string; duration_s: number | null; tss: number | null }[]).map((a) => ({ id: a.id, date: a.local_date, sport: a.sport, seconds: a.duration_s, tss: a.tss })),
    today,
  );
  const thisWeek = mine.filter((s) => s.date <= addDays(mon, 6));
  const nextWeek = mine.filter((s) => s.date > addDays(mon, 6));
  const week = plan ? (plan.weeks as PlanWeek[]).find((w) => w.week_start === mon) ?? null : null;
  const event = plan?.event_id ? events.find((e) => e.id === plan.event_id) ?? null : events.find((e) => e.date >= today && e.priority === "A") ?? null;
  const due = thisWeek.filter((s) => s.session_type !== "rest" && s.date < today);
  const doneN = due.filter((s) => ["done", "partial", "off"].includes(byPlan.get(s.id)?.compliance ?? "")).length;
  const left = thisWeek.filter((s) => s.session_type !== "rest" && s.date >= today && s.status === "planned" && !byPlan.get(s.id)?.activityId).length;

  return (
    <main>
      <div className="page-head">
        <div>
          <h1>To do</h1>
          <p className="muted sub">
            {plan ? (
              <>
                {plan.name}
                {week ? <>, week of {fmtDayShort(mon)}: {phaseLabel(week.phase)}{week.focus ? `, ${week.focus.toLowerCase()}` : ""}</> : null}
                {event ? <>. {event.name} in {daysBetween(today, event.date) >= 14 ? `${Math.floor(daysBetween(today, event.date) / 7)} weeks` : `${daysBetween(today, event.date)} days`}.</> : "."}
              </>
            ) : (
              "No plan yet: sessions you add by hand or through the coach still show here."
            )}
          </p>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <Link className="button quiet" href="/calendar/add">Add a workout</Link>
          <Link className="button quiet" href="/plan/progress">Am I on track?</Link>
        </div>
      </div>

      {!plan ? <p className="notice">Start a plan under <Link href="/plan/season#new-plan">Season</Link> and it fills this list week by week.</p> : null}

      <section className="panel">
        <div className="chart-head">
          <h3>This week</h3>
          <span className="small muted">{due.length ? `${doneN} of ${due.length} done so far` : ""}{left ? `${due.length ? ", " : ""}${left} to go` : ""}</span>
        </div>
        {thisWeek.length ? <Checklist rows={thisWeek} byPlan={byPlan} today={today} /> : <p className="small muted">Nothing planned this week.</p>}
      </section>

      {nextWeek.length ? (
        <section className="panel" style={{ marginTop: 16 }}>
          <div className="chart-head"><h3>Next week</h3><span className="small muted">Re-planned on Sunday from how this week went</span></div>
          <Checklist rows={nextWeek} byPlan={byPlan} today={today} />
        </section>
      ) : null}
    </main>
  );
}

function Checklist({ rows, byPlan, today }: { rows: SessionRow[]; byPlan: Map<number, Match>; today: string }) {
  return (
    <ul className="todo">
      {rows.map((s) => {
        const w = sessionWorkout(s);
        const m = byPlan.get(s.id);
        const key: Compliance | "moved" = s.status === "moved" ? "moved" : m?.compliance ?? "planned";
        const st = STATE[key];
        const open = key === "planned" && s.date >= today;
        return (
          <li key={s.id} className={`todo-item st-${key}${s.date === today ? " today" : ""}`}>
            <span className="todo-mark" aria-hidden="true">{st.mark}</span>
            <span className="todo-day">{fmtDayShort(s.date)}{s.slot !== "single" ? ` ${s.slot}` : ""}</span>
            <span className="todo-body">
              <Link href={m?.activityId ? `/activity/${m.activityId}` : `/plan/session/${s.id}`}>
                <span className={`dot-type t-${s.session_type}`} aria-hidden="true" /> {s.title ?? w?.name ?? s.session_type}
              </Link>
              <span className="small muted">
                {" "}{st.label}
                {s.planned_duration_s ? ` · ${fmtDuration(s.planned_duration_s)}` : ""}
                {m?.ratio && key !== "planned" ? ` · ${Math.round(m.ratio * 100)}% of plan` : ""}
              </span>
              {s.reason ? <span className="small muted todo-why">{s.adjusted_on === s.date ? "Changed this morning: " : "Why: "}{s.reason}</span> : null}
            </span>
            <span className="todo-acts">
              {w && w.blocks.length && s.session_type !== "race" && open ? <FitLink session={s.id} label=".FIT" /> : null}
              {open && !["rest", "strength", "core"].includes(s.session_type) && (w?.sport === "running" || w?.sport === "cycling" || !w) ? <Link className="small" href={`/routes?session=${s.id}`}>Route</Link> : null}
              {open && s.session_type !== "rest" ? (
                <form action={setSessionStatus}>
                  <input type="hidden" name="id" value={s.id} />
                  <input type="hidden" name="status" value="skipped" />
                  <input type="hidden" name="back" value="todo" />
                  <button type="submit" className="quiet small-btn">Skip</button>
                </form>
              ) : null}
              {key === "skipped" && s.date >= today ? (
                <form action={setSessionStatus}>
                  <input type="hidden" name="id" value={s.id} />
                  <input type="hidden" name="status" value="planned" />
                  <input type="hidden" name="back" value="todo" />
                  <button type="submit" className="quiet small-btn">Put back</button>
                </form>
              ) : null}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
