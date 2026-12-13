"use client";
// Sets for one strength session: one row per set, quick to fill on a phone.
// "Same again" adds a copy of the row above; the exercise box suggests lifts
// you've used before and the common ones.
import { useState } from "react";

export type EditRow = { exercise: string; reps: string; kg: string; kind: "active" | "rest" };

export function StrengthEditor({ activityId, initial, suggestions, action, copyAction, hasPrevious }: {
  activityId: number;
  initial: EditRow[];
  suggestions: string[];
  action: (fd: FormData) => void | Promise<void>;
  copyAction: (fd: FormData) => void | Promise<void>;
  hasPrevious: boolean;
}) {
  const [rows, setRows] = useState<EditRow[]>(initial.length ? initial : [{ exercise: "", reps: "", kg: "", kind: "active" }]);
  const set = (i: number, patch: Partial<EditRow>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const active = rows.filter((r) => r.kind === "active");
  return (
    <div>
      <form action={action}>
        <input type="hidden" name="activity_id" value={activityId} />
        <input type="hidden" name="count" value={active.length} />
        <datalist id="exercise-names">
          {suggestions.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
        <div className="table-wrap">
          <table className="sets">
            <thead>
              <tr><th>#</th><th>Exercise</th><th>Reps</th><th>kg</th><th></th></tr>
            </thead>
            <tbody>
              {active.map((r, k) => {
                const i = rows.indexOf(r);
                return (
                  <tr key={i}>
                    <td>{k + 1}</td>
                    <td>
                      <input name={`ex_${k}`} list="exercise-names" value={r.exercise} onChange={(e) => set(i, { exercise: e.target.value })} aria-label={`Set ${k + 1} exercise`} required style={{ minWidth: 140 }} />
                    </td>
                    <td>
                      <input name={`reps_${k}`} inputMode="numeric" value={r.reps} onChange={(e) => set(i, { reps: e.target.value })} aria-label={`Set ${k + 1} reps`} style={{ width: 56 }} />
                    </td>
                    <td>
                      <input name={`kg_${k}`} inputMode="decimal" value={r.kg} onChange={(e) => set(i, { kg: e.target.value })} aria-label={`Set ${k + 1} kg`} placeholder="body" style={{ width: 64 }} />
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      <button type="button" className="quiet small-btn" onClick={() => setRows((x) => [...x.slice(0, i + 1), { ...r }, ...x.slice(i + 1)])} title="Add the same set again">
                        Same again
                      </button>{" "}
                      <button type="button" className="quiet small-btn" onClick={() => setRows((x) => x.filter((_, j) => j !== i))} aria-label={`Remove set ${k + 1}`}>
                        ×
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="quiet" onClick={() => setRows((x) => [...x, { exercise: "", reps: "", kg: "", kind: "active" }])}>
            Add a set
          </button>
          <button type="submit">Save sets</button>
        </p>
      </form>
      {hasPrevious ? (
        <form action={copyAction}>
          <input type="hidden" name="activity_id" value={activityId} />
          <button type="submit" className="quiet small-btn">Copy the sets from my last strength session</button>
        </form>
      ) : null}
    </div>
  );
}
