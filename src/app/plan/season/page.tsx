// Plan → Season: the annual training plan (planned against done, by week and
// by sport), starting or ending a plan, and multi-race seasons.
import Link from "next/link";
import { createClient } from "@/lib/supabase/server.ts";
import { addDays, todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { fmtDayShort } from "@/engine/shared/format.ts";
import { latestZones } from "@/lib/data/zones.ts";
import { activePlan, planZones } from "@/lib/data/plan.ts";
import { TEMPLATES, phaseLabel } from "@/engine/plan/generator.ts";
import { AtpChart, type AtpWeek } from "@/components/plan/AtpChart.tsx";
import type { SeasonBlock } from "@/engine/plan/season.ts";
import { loadEvents, planWeeksDone, suggestedVolume, type SportWeek } from "@/lib/data/plan-view.ts";
import { archivePlan, createPlan, createSeason } from "../actions.ts";

export const dynamic = "force-dynamic";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const ERRORS: Record<string, string> = {
  plan_event: "Race templates need an event more than 3 weeks after the start date. Add the race under Events first.",
  plan: "That plan came out empty. Check the dates.",
  season: "Tick at least one future A race for the season.",
};

export default async function SeasonPage({ searchParams }: { searchParams: Promise<{ metric?: string; error?: string }> }) {
  const { metric: m, error } = await searchParams;
  const metric = m === "tss" ? "tss" : "hours";
  const today = todayIso(TIME_ZONE);
  const db = await createClient();
  const [events, plan, zones, vol] = await Promise.all([loadEvents(db, today), activePlan(db), latestZones(db), suggestedVolume(db, today)]);
  const { runH, endH, suggested } = vol;
  const upcoming = events.filter((e) => e.date >= today);
  const z = planZones(zones);
  let atp: AtpWeek[] = [];
  let bySport: SportWeek[] = [];
  if (plan) ({ atp, bySport } = await planWeeksDone(db, plan, today));
  const event = plan ? events.find((e) => e.id === plan.event_id) ?? null : null;

  return (
    <main>
      <div className="page-head">
        <div>
          <h1>Season</h1>
          <p className="muted sub">The annual training plan: phases, weekly hours and TSS, planned against done.</p>
        </div>
      </div>
      {error && ERRORS[error] ? <p className="notice warn" role="alert">{ERRORS[error]}</p> : null}
      {plan ? (
        <section className="panel">
          <div className="chart-head">
            <div>
              <h3>{plan.name}</h3>
              <p className="small muted" style={{ margin: 0 }}>
                {fmtDayShort(plan.start_date)} to {fmtDayShort(plan.end_date)}, {atp.length} weeks{event ? `, building to ${event.name} on ${fmtDayShort(event.date)}` : ""}
              </p>
            </div>
            <nav className="filters" aria-label="Chart measure" style={{ margin: 0 }}>
              <Link href="/plan/season" aria-current={metric === "hours" ? "true" : undefined}>Hours</Link>
              <Link href="/plan/season?metric=tss" aria-current={metric === "tss" ? "true" : undefined}>TSS</Link>
            </nav>
          </div>
          <AtpChart weeks={atp} metric={metric} today={today} eventDate={event?.date ?? null} />
          <details style={{ marginTop: 12 }}>
            <summary>Week by week</summary>
            <div className="table-wrap" style={{ marginTop: 8 }}>
              <table>
                <thead><tr><th>Week of</th><th>Phase</th><th style={{ textAlign: "left" }}>Focus</th><th>Planned h</th><th>Done h</th><th>Planned TSS</th><th>Done TSS</th></tr></thead>
                <tbody>
                  {atp.map((w) => (
                    <tr key={w.week_start} className={today >= w.week_start && today <= addDays(w.week_start, 6) ? "current" : ""}>
                      <td>{fmtDayShort(w.week_start)}</td>
                      <td>{phaseLabel(w.phase)}</td>
                      <td style={{ textAlign: "left", whiteSpace: "normal" }}>{w.focus}</td>
                      <td>{w.hours.toFixed(1)}</td>
                      <td>{w.week_start <= today ? w.doneHours.toFixed(1) : "–"}</td>
                      <td>{w.tss}</td>
                      <td>{w.week_start <= today ? w.doneTss : "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>

          {bySport.length ? (
            <details style={{ marginTop: 12 }} open>
              <summary>By sport, planned against done (hours)</summary>
              <div className="table-wrap" style={{ marginTop: 8 }}>
                <table>
                  <thead><tr><th>Week of</th><th>Phase</th><th>Swim</th><th>Bike</th><th>Run</th><th>Strength</th></tr></thead>
                  <tbody>
                    {bySport.map((w) => {
                      const past = w.week <= today;
                      const cell = (k: "swim" | "bike" | "run" | "strength") => (past ? `${w.done[k].toFixed(1)} / ${w.planned[k].toFixed(1)}` : w.planned[k].toFixed(1));
                      return (
                        <tr key={w.week} className={today >= w.week && today <= addDays(w.week, 6) ? "current" : ""}>
                          <td>{fmtDayShort(w.week)}</td><td>{phaseLabel(w.phase)}</td>
                          <td><span className="legend"><span><i style={{ background: "var(--swim)" }} />{cell("swim")}</span></span></td>
                          <td><span className="legend"><span><i style={{ background: "var(--bike)" }} />{cell("bike")}</span></span></td>
                          <td><span className="legend"><span><i style={{ background: "var(--run)" }} />{cell("run")}</span></span></td>
                          <td>{cell("strength")}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="small muted">Done / planned for past weeks. The chart above shows running hours, which the weekly safety cap applies to.</p>
            </details>
          ) : null}

          <form action={archivePlan} style={{ marginTop: 14 }}>
            <input type="hidden" name="id" value={plan.id} />
            <button type="submit" className="quiet small-btn">End this plan</button>
            <span className="small muted"> Removes its sessions from today on. Done sessions stay.</span>
          </form>
        </section>
      ) : (
        <p className="muted">No plan yet. Pick a template below: it fills your calendar with sessions, phase by phase.</p>
      )}

      <details className="panel" id="new-plan" style={{ marginTop: 12 }} open={!plan}>
        <summary>{plan ? "Start a new plan (replaces the current one)" : "Start a plan"}</summary>
        <form action={createPlan} style={{ marginTop: 12 }}>
          <fieldset className="templates">
            <legend className="small muted">Template</legend>
            {TEMPLATES.map((t, i) => (
              <label key={t.key} className="template">
                <input type="radio" name="template" value={t.key} defaultChecked={upcoming.length ? t.key === "10k" : i === 0} />
                <span><strong>{t.label}</strong><span className="small muted">{t.summary}</span></span>
              </label>
            ))}
          </fieldset>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="p-event">Race (race templates)</label>
              <select id="p-event" name="event_id" defaultValue={upcoming.find((e) => e.priority === "A")?.id ?? ""}>
                <option value="">None</option>
                {upcoming.map((e) => <option key={e.id} value={e.id}>{e.name}, {fmtDayShort(e.date)}</option>)}
              </select>
            </div>
            <div className="field"><label htmlFor="p-start">Start</label><input id="p-start" type="date" name="start" defaultValue={today} /></div>
            <div className="field"><label htmlFor="p-weeks">Weeks (base template)</label><input id="p-weeks" type="number" name="weeks" min={4} max={52} defaultValue={12} /></div>
            <div className="field">
              <label htmlFor="p-days">Run days a week</label>
              <input id="p-days" type="number" name="run_days" min={3} max={7} defaultValue={4} />
            </div>
            <div className="field">
              <label htmlFor="p-long">Long run on</label>
              <select id="p-long" name="long_day" defaultValue={6}>{DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select>
            </div>
            <div className="field"><label htmlFor="p-str">Strength a week</label><input id="p-str" type="number" name="strength" min={0} max={3} defaultValue={2} /></div>
            <div className="field">
              <label htmlFor="p-sh">Hours in week 1 (running; all sports for triathlon)</label>
              <input id="p-sh" name="start_hours" inputMode="decimal" defaultValue={suggested} />
              <p className="small muted" style={{ margin: "4px 0 0" }}>Last 4 weeks: {runH.toFixed(1)} h running, {endH.toFixed(1)} h of all endurance a week.</p>
            </div>
            <div className="field"><label htmlFor="p-mh">Most hours a week</label><input id="p-mh" name="max_hours" inputMode="decimal" defaultValue={Math.max(4, Math.ceil(suggested * 2.5))} /></div>
            <div className="field checkbox">
              <label><input type="checkbox" name="double" /> Double threshold days when volume allows (6 h a week or more)</label>
            </div>
            <div className="field">
              <label htmlFor="p-pool">Triathlon: pool days a week</label>
              <input id="p-pool" type="number" name="pool_days" min={0} max={3} defaultValue={3} />
            </div>
            <div className="field checkbox">
              <label><input type="checkbox" name="bike_outdoor" defaultChecked /> Triathlon: long rides outdoors (otherwise capped at 2 h indoors)</label>
            </div>
            <div className="field"><label htmlFor="p-name">Name (optional)</label><input id="p-name" name="name" /></div>
          </div>
          <p className="small muted">
            Volume rises 8% a week at most, every 4th week is lighter, and threshold work starts only once a week reaches 2 hours. Threshold sessions use your zones: LT1 {z.lt1} bpm, LTHR {z.lthr} bpm, threshold {Math.floor(z.thresholdPace / 60)}:{String(z.thresholdPace % 60).padStart(2, "0")}/km.
          </p>
          <button type="submit">Create the plan</button>
        </form>
      </details>


      <h2 id="season">Several races</h2>
      <h2 id="season">Season</h2>
      {(() => {
        const blocks = ((plan?.settings as { season?: { blocks: SeasonBlock[] } } | undefined)?.season?.blocks ?? []);
        const aRaces = upcoming.filter((e) => e.priority === "A");
        return (
          <section className="panel">
            {blocks.length ? (
              <>
                <p className="small" style={{ marginTop: 0 }}>Your season, in blocks. Each finished block gets a replay.</p>
                <ul className="plain small">
                  {blocks.map((b) => (
                    <li key={b.start}>
                      <strong>{b.kind === "build" ? `Build to ${b.race?.name}` : "Recovery"}</strong> · {fmtDayShort(b.start)} to {fmtDayShort(b.end)}{b.kind === "build" ? `, from ${b.startHours} h to a peak of ${b.peakHours} h a week` : `, about ${b.peakHours} h a week, easy only`}
                    </li>
                  ))}
                </ul>
                <p className="small"><Link href="/plan/season/replay">Block replays</Link></p>
              </>
            ) : (
              <p className="small muted" style={{ marginTop: 0 }}>Plan several A races at once: a build to each, a recovery block after it (1 week after a sprint, Olympic or 10K, 2 after a 70.3 or half, 3 after an Ironman or marathon), and the next build starting from the fitness you carried over.</p>
            )}
            {aRaces.length ? (
              <details>
                <summary className="small">{blocks.length ? "Rebuild the season" : "Build a season"}</summary>
                <form action={createSeason} className="form-grid" style={{ marginTop: 8 }}>
                  <fieldset className="field" style={{ border: 0, padding: 0 }}>
                    <legend className="small muted">A races in the season</legend>
                    {aRaces.map((e) => <label key={e.id} className="small" style={{ display: "block" }}><input type="checkbox" name="season_event" value={e.id} defaultChecked /> {e.name}, {fmtDayShort(e.date)}</label>)}
                  </fieldset>
                  <div className="field"><label htmlFor="s-start">Start</label><input id="s-start" type="date" name="start" defaultValue={today} /></div>
                  <div className="field"><label htmlFor="s-sh">Hours a week to start</label><input id="s-sh" name="start_hours" inputMode="decimal" defaultValue={suggested} /></div>
                  <div className="field"><label htmlFor="s-mh">Most hours a week</label><input id="s-mh" name="max_hours" inputMode="decimal" defaultValue={Math.max(6, Math.ceil(suggested * 2.5))} /></div>
                  <div className="field"><label htmlFor="s-pool">Pool days a week</label><input id="s-pool" type="number" name="pool_days" min={0} max={3} defaultValue={3} /></div>
                  <div className="field"><label htmlFor="s-str">Strength a week</label><input id="s-str" type="number" name="strength" min={0} max={3} defaultValue={2} /></div>
                  <div className="field checkbox"><label><input type="checkbox" name="bike_outdoor" defaultChecked /> Long rides outdoors</label></div>
                  <div><button type="submit">{blocks.length ? "Rebuild (replaces the current plan)" : "Build the season (replaces the current plan)"}</button></div>
                </form>
              </details>
            ) : <p className="small muted">Add your A races under <Link href="/plan/events">Events</Link> first.</p>}
          </section>
        );
      })()}

    </main>
  );
}
