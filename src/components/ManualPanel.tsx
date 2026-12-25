import type { Activity } from "@/components/ActivityView.tsx";

/** Edit or delete a workout added by hand. Garmin activities can't be changed here. */
export function ManualPanel({ a, error, actions }: { a: Activity; error: string | null; actions: { update: (f: FormData) => Promise<void>; remove: (f: FormData) => Promise<void> } }) {
  const min = a.duration_s ? Math.round(Number(a.duration_s) / 60) : "";
  const km = a.distance_m ? Math.round(Number(a.distance_m) / 10) / 100 : "";
  return (
    <details className="panel" style={{ marginBottom: 16 }}>
      <summary>Added by hand · edit or delete</summary>
      {error ? <p className="notice warn" role="alert">{error}</p> : null}
      <form action={actions.update} className="form-grid" style={{ marginTop: 12 }}>
        <input type="hidden" name="id" value={a.id} />
        <div className="field"><label htmlFor="m-title">Title</label><input id="m-title" name="title" defaultValue={a.name ?? ""} maxLength={80} /></div>
        <div className="field"><label htmlFor="m-dur">Duration (min or h:mm)</label><input id="m-dur" name="duration" defaultValue={String(min)} inputMode="numeric" required /></div>
        <div className="field"><label htmlFor="m-dist">Distance, km</label><input id="m-dist" name="distance" defaultValue={String(km)} inputMode="decimal" /></div>
        <div className="field"><label htmlFor="m-hr">Average HR</label><input id="m-hr" name="avg_hr" defaultValue={a.avg_hr ? String(Math.round(Number(a.avg_hr))) : ""} inputMode="numeric" /></div>
        <div className="field"><button type="submit" className="small-btn">Save</button></div>
      </form>
      <p className="small muted">RPE, feel and notes are in the log below; changing the RPE re-scores the session.</p>
      <form action={actions.remove}>
        <input type="hidden" name="id" value={a.id} />
        <button type="submit" className="quiet small-btn">Delete this workout</button>
      </form>
    </details>
  );
}
