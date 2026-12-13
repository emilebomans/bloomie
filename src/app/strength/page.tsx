// Strength: sessions a week, progress per lift (estimated 1RM, or reps for
// bodyweight lifts), sessions still waiting for an RPE, and every session.
import Link from "next/link";
import { createClient } from "@/lib/supabase/server.ts";
import { strengthHistory } from "@/lib/data/analysis.ts";
import { progression, progressPct, volumeLoad, liftSummaries } from "@/engine/analysis/strength.ts";
import { addDays, todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { fmtDayShort, fmtDuration, fmtNum } from "@/engine/shared/format.ts";
import { LineChart } from "@/components/viz/LineChart.tsx";
import { RpePrompt } from "@/components/analysis/StrengthPanel.tsx";
import { saveRpe } from "@/app/activity/[id]/actions.ts";

export const dynamic = "force-dynamic";

export default async function StrengthPage() {
  const db = await createClient();
  const today = todayIso(TIME_ZONE);
  const hist = await strengthHistory(db);
  const prog = [...progression(hist).values()].sort((a, b) => b.points.length - a.points.length || a.exercise.localeCompare(b.exercise));
  const last8 = hist.filter((h) => h.date > addDays(today, -56));
  const unrated = hist.filter((h) => h.rpe === null && h.date > addDays(today, -21)).reverse();
  const withSets = hist.filter((h) => h.sets.some((s) => s.kind === "active")).length;

  return (
    <main>
      <div className="page-head">
        <div>
          <h1>Strength</h1>
          <p className="muted sub">
            {last8.length} sessions in the last 8 weeks ({(last8.length / 8).toFixed(1)} a week; runners benefit from 2). {withSets} of {hist.length} sessions have sets logged.
          </p>
        </div>
      </div>

      {unrated.length ? (
        <>
          <h2>Rate these</h2>
          {unrated.map((h) => (
            <div key={h.activityId}>
              <p className="small" style={{ margin: "8px 0 4px" }}>
                <Link href={`/activity/${h.activityId}`}>{fmtDayShort(h.date)}, {h.name ?? "Strength"}, {fmtDuration(h.durationS)}</Link>
              </p>
              <RpePrompt activityId={h.activityId} action={saveRpe} back="strength" />
            </div>
          ))}
        </>
      ) : null}

      <h2>Progress per lift</h2>
      {prog.length ? (
        <div className="grid-2">
          {prog.map((p) => {
            const weighted = p.points.some((x) => x.e1rm !== null || x.topKg !== null);
            const pct = progressPct(p.points);
            return (
              <section className="panel" key={p.exercise}>
                <div className="chart-head">
                  <h3>{p.exercise}</h3>
                  <span className="small muted">
                    {p.muscle}
                    {pct !== null && Math.abs(pct) >= 1 ? `, ${pct > 0 ? "+" : ""}${Math.round(pct)}% since ${fmtDayShort(p.points[0].date)}` : ""}
                  </span>
                </div>
                {p.points.length >= 2 ? (
                  <LineChart
                    title={weighted ? `${p.exercise}: estimated 1RM and heaviest set (kg)` : `${p.exercise}: reps per session`}
                    x={p.points.map((x) => x.date)}
                    series={
                      weighted
                        ? [
                            { key: "e1rm", label: "Est. 1RM", color: "var(--brand)", values: p.points.map((x) => x.e1rm) },
                            { key: "top", label: "Heaviest set", color: "var(--threshold)", values: p.points.map((x) => x.topKg) },
                          ]
                        : [{ key: "reps", label: "Reps", color: "var(--brand)", values: p.points.map((x) => x.reps) }]
                    }
                    height={160}
                    unit={weighted ? "dec1" : "int"}
                    table={false}
                  />
                ) : (
                  <p className="small muted">
                    Once so far ({fmtDayShort(p.points[0].date)}
                    {p.points[0].topKg ? `, ${fmtNum(p.points[0].topKg, 1)} kg` : `, ${p.points[0].reps} reps`}). The chart starts with the second session.
                  </p>
                )}
              </section>
            );
          })}
        </div>
      ) : (
        <p className="notice">No sets logged yet. Open a strength session and add what you did; your watch mostly records one long set without weights, so this is where progress starts.</p>
      )}

      <h2>Sessions</h2>
      <div className="panel table-wrap">
        <table>
          <thead><tr><th>Date</th><th>Session</th><th>Time</th><th>Exercises</th><th>Volume</th><th>RPE</th></tr></thead>
          <tbody>
            {[...hist].reverse().map((h) => (
              <tr key={h.activityId}>
                <td>{fmtDayShort(h.date)}</td>
                <td><Link href={`/activity/${h.activityId}`}>{h.name ?? "Strength"}</Link></td>
                <td>{fmtDuration(h.durationS)}</td>
                <td>{liftSummaries(h.sets).length || <span className="muted">none logged</span>}</td>
                <td>{volumeLoad(h.sets) ? `${fmtNum(volumeLoad(h.sets))} kg` : ""}</td>
                <td>{h.rpe ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
