// A strength session: how hard it was (RPE), each lift with volume and
// estimated 1RM against last time, and the set editor.
import Link from "next/link";
import { liftSummaries, volumeLoad, type StrengthSet } from "@/engine/analysis/strength.ts";
import { fmtNum } from "@/engine/shared/format.ts";
import { StrengthEditor, type EditRow } from "./StrengthEditor.tsx";

type Hist = { date: string; activityId: number; sets: StrengthSet[] }[];
type Act = (fd: FormData) => void | Promise<void>;

export function RpePrompt({ activityId, action, back }: { activityId: number; action: Act; back?: "strength" }) {
  return (
    <form action={action} className="notice" style={{ marginBottom: 12 }}>
      <input type="hidden" name="activity_id" value={activityId} />
      {back ? <input type="hidden" name="back" value={back} /> : null}
      <p style={{ margin: "0 0 8px" }}>
        <strong>How hard was it?</strong> <span className="small muted">RPE sets this session&apos;s load (minutes × RPE ÷ 6).</span>
      </p>
      <div className="rating">
        {Array.from({ length: 10 }, (_, i) => (
          <button key={i} type="submit" name="rpe" value={i + 1} className="quiet small-btn" style={{ minWidth: 36 }}>
            {i + 1}
          </button>
        ))}
      </div>
    </form>
  );
}

export function StrengthPanel({ activityId, sets, source, history, date, rpe, suggestions, saved, actions }: {
  activityId: number;
  sets: StrengthSet[];
  source: "watch" | "you" | null;
  history: Hist;
  date: string;
  rpe: number | null;
  suggestions: string[];
  saved: boolean;
  actions: { save: Act; copy: Act; rpe: Act };
}) {
  const lifts = liftSummaries(sets);
  const earlier = history.filter((h) => h.activityId !== activityId && h.date <= date);
  const last = (name: string) => {
    for (let i = earlier.length - 1; i >= 0; i--) {
      const l = liftSummaries(earlier[i].sets).find((x) => x.exercise.toLowerCase() === name.toLowerCase());
      if (l) return { ...l, date: earlier[i].date };
    }
    return null;
  };
  const rows: EditRow[] = sets.filter((s) => s.kind === "active").map((s) => ({ exercise: s.exercise, reps: s.reps === null ? "" : String(s.reps), kg: s.kg === null ? "" : String(s.kg), kind: "active" }));
  const hasPrevious = earlier.some((h) => h.sets.some((s) => s.kind === "active"));

  return (
    <>
      <h2>Sets</h2>
      <section className="panel">
        {rpe === null ? <RpePrompt activityId={activityId} action={actions.rpe} /> : <p className="small muted" style={{ marginTop: 0 }}>RPE {rpe} of 10.</p>}
        {saved ? <p className="saved" role="status">Sets saved</p> : null}
        {lifts.length ? (
          <>
            <div className="stats" style={{ marginBottom: 12 }}>
              <div className="stat"><div className="k">Exercises</div><div className="v">{lifts.length}</div></div>
              <div className="stat"><div className="k">Sets</div><div className="v">{lifts.reduce((p, l) => p + l.sets, 0)}</div></div>
              <div className="stat"><div className="k">Volume load</div><div className="v">{fmtNum(volumeLoad(sets))}<small>kg</small></div></div>
            </div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Exercise</th><th>Sets</th><th>Reps</th><th>Heaviest</th><th title="Epley: kg × (1 + reps/30), up to 12 reps">Est. 1RM</th><th>Last time</th></tr></thead>
                <tbody>
                  {lifts.map((l) => {
                    const p = last(l.exercise);
                    const delta = p?.e1rm && l.e1rm ? ((l.e1rm - p.e1rm) / p.e1rm) * 100 : null;
                    return (
                      <tr key={l.exercise}>
                        <td>{l.exercise}</td>
                        <td>{l.sets}</td>
                        <td>{l.reps}</td>
                        <td>{l.heaviest ? `${fmtNum(l.heaviest.kg, l.heaviest.kg % 1 ? 1 : 0)} kg × ${l.heaviest.reps}` : "bodyweight"}</td>
                        <td>{l.e1rm ? `${fmtNum(l.e1rm)} kg` : ""}</td>
                        <td className="small muted">
                          {p ? `${p.date.slice(5)}: ${p.heaviest ? `${fmtNum(p.heaviest.kg, p.heaviest.kg % 1 ? 1 : 0)} kg × ${p.heaviest.reps}` : `${p.reps} reps`}` : "first time"}
                          {delta !== null && Math.abs(delta) >= 1 ? <span className={delta > 0 ? "" : "warn"}> ({delta > 0 ? "+" : ""}{Math.round(delta)}%)</span> : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="small muted">{source === "watch" ? "Imported from the watch. Fix anything it miscounted below." : null} Progress per lift is on <Link href="/metrics/strength">Strength</Link>.</p>
          </>
        ) : (
          <p className="small muted" style={{ marginTop: 0 }}>The watch logged no usable sets for this session. Add what you did, or copy your last session and adjust.</p>
        )}
        <details open={!lifts.length}>
          <summary style={{ cursor: "pointer", margin: "8px 0" }}>{lifts.length ? "Edit sets" : "Add sets"}</summary>
          <StrengthEditor activityId={activityId} initial={rows} suggestions={suggestions} action={actions.save} copyAction={actions.copy} hasPrevious={hasPrevious && !rows.length} />
        </details>
      </section>
    </>
  );
}

