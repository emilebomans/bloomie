// Calendar → Add a workout by hand: planned (checked by the same rules as
// every other plan change) or already done (counted toward fitness).
import Link from "next/link";
import { todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { fmtDayLong } from "@/engine/shared/format.ts";
import { CUSTOM_SPORTS, CUSTOM_TYPES } from "@/engine/plan/custom.ts";
import { addDoneWorkout, addPlannedWorkout } from "../actions.ts";

export const dynamic = "force-dynamic";

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export default async function AddWorkoutPage({ searchParams }: { searchParams: Promise<{ date?: string; mode?: string; error?: string }> }) {
  const q = await searchParams;
  const today = todayIso(TIME_ZONE);
  const date = ISO.test(q.date ?? "") ? (q.date as string) : today;
  const mode = q.mode === "plan" || q.mode === "done" ? q.mode : date < today ? "done" : "plan";
  const link = (m: string) => `/calendar/add?${new URLSearchParams({ date, mode: m }).toString()}`;
  return (
    <main className="narrow">
      <div className="page-head">
        <div>
          <p className="small muted" style={{ marginBottom: 4 }}><Link href={`/calendar?m=${date.slice(0, 7)}`}>Calendar</Link></p>
          <h1>Add a workout</h1>
          <p className="muted sub">{fmtDayLong(date)}</p>
        </div>
      </div>
      <nav className="filters" aria-label="Kind of workout">
        <Link href={link("plan")} aria-current={mode === "plan" ? "true" : undefined}>Plan it</Link>
        <Link href={link("done")} aria-current={mode === "done" ? "true" : undefined}>Already done</Link>
      </nav>
      {q.error ? <p className="notice warn" role="alert">{q.error}</p> : null}

      {mode === "plan" ? (
        <section className="panel">
          <p className="small muted" style={{ marginTop: 0 }}>
            A session of your own on the plan. It gets the same checks as every plan change (no hard days back to back, weekly caps, nothing harder while ill), shows on Today, and has Undo. For a structured session with reps and watch targets, pick one from the <Link href="/plan/library">workout library</Link>.
          </p>
          <form action={addPlannedWorkout} className="form-grid">
            <div className="field"><label htmlFor="p-date">Date</label><input id="p-date" type="date" name="date" defaultValue={date} required /></div>
            <div className="field">
              <label htmlFor="p-sport">Sport</label>
              <select id="p-sport" name="sport" defaultValue="running">
                {CUSTOM_SPORTS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="p-type">Type</label>
              <select id="p-type" name="type" defaultValue="easy">
                {CUSTOM_TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
              </select>
            </div>
            <div className="field"><label htmlFor="p-dur">Duration (min or h:mm)</label><input id="p-dur" name="duration" inputMode="numeric" placeholder="45" /></div>
            <div className="field"><label htmlFor="p-dist">Distance, km (optional)</label><input id="p-dist" name="distance" inputMode="decimal" /></div>
            <div className="field">
              <label htmlFor="p-slot">Time of day</label>
              <select id="p-slot" name="slot" defaultValue="single">
                <option value="single">Any time</option>
                <option value="am">Morning</option>
                <option value="pm">Afternoon</option>
              </select>
            </div>
            <div className="field"><label htmlFor="p-title">Title (optional)</label><input id="p-title" name="title" maxLength={80} placeholder="For example: Club run" /></div>
            <div className="field"><label htmlFor="p-tss">TSS (optional)</label><input id="p-tss" name="tss" inputMode="numeric" placeholder="Estimated from type and time" /></div>
            <div className="field" style={{ gridColumn: "1 / -1" }}><label htmlFor="p-notes">Notes (optional)</label><input id="p-notes" name="notes" maxLength={300} placeholder="Route, who with, what to focus on" /></div>
            <div className="field"><button type="submit">Add to plan</button></div>
          </form>
        </section>
      ) : (
        <section className="panel">
          <p className="small muted" style={{ marginTop: 0 }}>
            A session the watch didn&apos;t record. It counts toward fitness, fatigue and form: by pace for a run with a distance, by heart rate if you give one, otherwise by time × RPE. Garmin never overwrites it, and you can edit or delete it from its page.
          </p>
          <form action={addDoneWorkout} className="form-grid">
            <div className="field"><label htmlFor="d-date">Date</label><input id="d-date" type="date" name="date" defaultValue={date > today ? today : date} max={today} required /></div>
            <div className="field"><label htmlFor="d-time">Start time</label><input id="d-time" type="time" name="time" defaultValue="07:00" required /></div>
            <div className="field">
              <label htmlFor="d-sport">Sport</label>
              <select id="d-sport" name="sport" defaultValue="running">
                {CUSTOM_SPORTS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select>
            </div>
            <div className="field"><label htmlFor="d-dur">Duration (min or h:mm)</label><input id="d-dur" name="duration" inputMode="numeric" required placeholder="45" /></div>
            <div className="field"><label htmlFor="d-dist">Distance, km</label><input id="d-dist" name="distance" inputMode="decimal" /></div>
            <div className="field"><label htmlFor="d-hr">Average HR</label><input id="d-hr" name="avg_hr" inputMode="numeric" /></div>
            <div className="field"><label htmlFor="d-elev">Climb, m</label><input id="d-elev" name="elevation" inputMode="numeric" /></div>
            <div className="field"><label htmlFor="d-title">Title</label><input id="d-title" name="title" maxLength={80} placeholder="For example: Spinning class" /></div>
            <fieldset className="field chips" style={{ gridColumn: "1 / -1" }}>
              <legend className="small">How hard was it? (RPE, 1 very easy to 10 all-out)</legend>
              {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                <label key={n}><input type="radio" name="rpe" value={n} /><span>{n}</span></label>
              ))}
            </fieldset>
            <fieldset className="field chips" style={{ gridColumn: "1 / -1" }}>
              <legend className="small">How did you feel?</legend>
              {["Very weak", "Weak", "Normal", "Strong", "Very strong"].map((l, i) => (
                <label key={l}><input type="radio" name="feel" value={i + 1} /><span>{l}</span></label>
              ))}
            </fieldset>
            <div className="field" style={{ gridColumn: "1 / -1" }}><label htmlFor="d-notes">Notes</label><input id="d-notes" name="notes" maxLength={2000} /></div>
            <div className="field"><button type="submit">Save workout</button></div>
          </form>
        </section>
      )}
    </main>
  );
}
