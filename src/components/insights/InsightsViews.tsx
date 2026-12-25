import Link from "next/link";
import { addDays } from "@/engine/metrics/dates.ts";
import { fmtDayShort } from "@/engine/shared/format.ts";
import { areaLabel } from "@/engine/insights/types.ts";
import { fmtChange, fmtMeasure } from "@/engine/insights/format.ts";
import { EXPERIMENT_METRICS, EXPERIMENT_TEMPLATES, MONTH_POINTS, type Evaluation, type ExperimentResult, type ExperimentRow, type MeasureChange, type MonthlyRow, type WeeklyReview } from "@/engine/insights/engine.ts";
import { endExperiment, startExperiment } from "@/app/plan/insights/actions.ts";
import { InsightCard, OutcomeLine } from "./InsightCard.tsx";

// ---------- Now ----------

export function NowView({ ev, goalKeys }: { ev: Evaluation; goalKeys?: Set<string> }) {
  const open = ev.cards.filter((c) => c.state === "open");
  const working = ev.cards.filter((c) => c.state === "working");
  const snoozed = ev.cards.filter((c) => c.state === "snoozed");
  const dismissed = ev.cards.filter((c) => c.state === "dismissed");
  return (
    <>
      <section aria-label="Areas" className="areas">
        {ev.checks.areas.map((a) => (
          <a key={a.area} href={`#area-${a.area}`} className={`area ${a.status}`} title={a.note}>
            <i aria-hidden="true" />
            <span>
              <strong>{areaLabel(a.area)}</strong>
              <span className="small muted">{a.status === "gap" ? `${ev.cards.filter((c) => c.area === a.area).length} to look at` : a.status === "ok" ? "On target" : "Not enough data"}</span>
            </span>
          </a>
        ))}
      </section>

      {ev.closed.length ? (
        <section className="panel" aria-label="Closed gaps">
          <h3>What moved since you acted</h3>
          {ev.closed.map((o) => <OutcomeLine key={o.key} o={o} />)}
        </section>
      ) : null}

      <h2>{open.length ? `${open.length} to look at, most important first` : "Nothing new to look at"}</h2>
      <div className="insights">
        {open.map((c) => <InsightCard key={c.key} card={c} today={ev.today} goalKeys={goalKeys} />)}
      </div>

      {working.length ? (
        <>
          <h2>You're working on</h2>
          <div className="insights">{working.map((c) => <InsightCard key={c.key} card={c} today={ev.today} goalKeys={goalKeys} />)}</div>
        </>
      ) : null}

      {snoozed.length || dismissed.length ? (
        <details className="panel" style={{ marginTop: 24 }}>
          <summary>Put off ({snoozed.length}) and not relevant ({dismissed.length})</summary>
          <div className="insights" style={{ marginTop: 12 }}>
            {[...snoozed, ...dismissed].map((c) => <InsightCard key={c.key} card={c} today={ev.today} />)}
          </div>
        </details>
      ) : null}

      <h2>All areas</h2>
      <div className="panel table-wrap">
        <table>
          <thead><tr><th>Area</th><th>Status</th><th style={{ textAlign: "left" }}>Now</th></tr></thead>
          <tbody>
            {ev.checks.areas.map((a) => (
              <tr key={a.area} id={`area-${a.area}`}>
                <td>{areaLabel(a.area)}</td>
                <td><span className={`dot ${a.status}`} />{a.status === "gap" ? "Gap" : a.status === "ok" ? "On target" : "No data"}</td>
                <td style={{ textAlign: "left", whiteSpace: "normal" }}>{a.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

// ---------- Weekly ----------

function Changes({ items }: { items: MeasureChange[] }) {
  return (
    <ul className="plain">
      {items.map((m) => (
        <li key={m.key}>
          <strong>{m.label}</strong>: {fmtMeasure(m.before, m.fmt)} → {fmtMeasure(m.now, m.fmt)} <span className="muted">({fmtChange(m.before, m.now, m.fmt)})</span>
        </li>
      ))}
    </ul>
  );
}

export function WeekView({ review, today }: { review: WeeklyReview; today: string }) {
  return (
    <>
      <p className="muted">Week of {fmtDayShort(review.weekOf)} to {fmtDayShort(today)}, against a week earlier. Ready every Sunday on Today.</p>
      <h2>Top 3 gaps</h2>
      {review.top.length ? (
        <div className="insights">{review.top.map((c) => <InsightCard key={c.key} card={c} today={today} compact />)}</div>
      ) : (
        <p>No gaps this week.</p>
      )}
      <div className="split-even">
        <section className="panel">
          <h3>What improved</h3>
          {review.resolved.length ? (
            <ul className="plain">{review.resolved.map((r) => <li key={r.key}>Closed: {r.title.charAt(0).toLowerCase() + r.title.slice(1)}</li>)}</ul>
          ) : null}
          {review.improved.length ? <Changes items={review.improved} /> : !review.resolved.length ? <p className="muted">Nothing moved enough to count this week.</p> : null}
        </section>
        <section className="panel">
          <h3>What slipped</h3>
          {review.slipped.length ? <Changes items={review.slipped} /> : <p className="muted">Nothing got worse.</p>}
        </section>
      </div>
      {review.next ? (
        <section className="panel" style={{ marginTop: 16 }}>
          <h3>Try next</h3>
          <p>{review.next.chosenAction}</p>
          <p className="small"><Link href={`/plan/insights#${review.next.key.replace(".", "-")}`}>Respond on the card</Link></p>
        </section>
      ) : null}
    </>
  );
}

// ---------- Monthly ----------

export function MonthView({ rows, today }: { rows: MonthlyRow[]; today: string }) {
  const heads = MONTH_POINTS.map((d) => (d === 0 ? "Now" : fmtDayShort(addDays(today, -d))));
  return (
    <>
      <p className="muted">Every measure 90, 60 and 30 days ago and now, and how many of the last 30 days showed a gap in each area.</p>
      <div className="panel table-wrap">
        <table>
          <thead>
            <tr><th>Measure</th>{heads.map((h) => <th key={h}>{h}</th>)}<th>Trend</th><th>Gap days, 30</th></tr>
          </thead>
          {rows.map((r) => (
            <tbody key={r.area}>
              <tr className="group"><td colSpan={7}><strong>{areaLabel(r.area)}</strong> <span className="muted small">{r.note}</span></td></tr>
              {r.measures.map((m, i) => {
                const first = m.values.find((v) => v !== null) ?? null;
                const last = m.values[m.values.length - 1];
                const dir = first !== null && last !== null && first !== last ? ((last > first) === (m.better === "higher") ? "better" : "worse") : null;
                return (
                  <tr key={m.key}>
                    <td>{m.label}</td>
                    {m.values.map((v, j) => <td key={j}>{fmtMeasure(v, m.fmt)}</td>)}
                    <td className={dir ?? "muted"}>{dir && first !== null && last !== null ? fmtChange(first, last, m.fmt) : "–"}</td>
                    <td>{i === 0 ? <span className="gapbar" style={{ ["--w" as string]: `${(r.gapDays / 30) * 100}%` }}>{r.gapDays}</span> : ""}</td>
                  </tr>
                );
              })}
            </tbody>
          ))}
        </table>
      </div>
      <p className="small muted">Trend compares the oldest value shown with now; green is the better direction for that measure.</p>
    </>
  );
}

// ---------- Experiments ----------

const VERDICT = { better: "Clear change, in the good direction", worse: "Clear change, in the wrong direction", noise: "Within day-to-day noise", too_little_data: "Not enough days yet" } as const;

function Result({ r }: { r: ExperimentResult }) {
  return (
    <div className="table-wrap">
      <table>
        <thead><tr><th>Metric</th><th>Before</th><th>During</th><th>Change</th><th style={{ textAlign: "left" }}>Reading</th></tr></thead>
        <tbody>
          {r.metrics.map((m) => {
            const spread = m.metric === "sleep_mid";
            const b = spread ? m.before.sd : m.before.mean;
            const d = spread ? m.during.sd : m.during.mean;
            return (
              <tr key={m.metric}>
                <td>{m.label}{spread ? " (spread)" : ""}</td>
                <td>{b === null ? "–" : spread ? `${Math.round(b)} min` : fmtMeasure(b, m.fmt)}</td>
                <td>{d === null ? "–" : spread ? `${Math.round(d)} min` : fmtMeasure(d, m.fmt)}</td>
                <td>{b !== null && d !== null ? (spread ? `${d - b > 0 ? "+" : "−"}${Math.round(Math.abs(d - b))} min` : fmtChange(b, d, m.fmt)) : "–"}</td>
                <td style={{ textAlign: "left" }} className={m.verdict === "better" ? "better" : m.verdict === "worse" ? "worse" : "muted"}>
                  {VERDICT[m.verdict]}{m.d !== null ? ` (d ${m.d})` : ""}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function ExperimentsView({ items, today, error }: { items: { e: ExperimentRow; result: ExperimentResult }[]; today: string; error: string | null }) {
  const running = items.filter((x) => x.e.status === "running");
  const past = items.filter((x) => x.e.status !== "running");
  return (
    <>
      <p className="muted">
        Two weeks of one change, compared with the two weeks before. A change counts as clear when it is at least half a typical day-to-day swing (d ≥ 0.5) with 10 days of data on each side.
        One test can't rule out other causes, such as a hard work week or a cold.
      </p>

      {running.map(({ e, result }) => (
        <section className="panel" key={e.id}>
          <div className="chart-head">
            <h3>{e.title}</h3>
            <span className="muted small">Day {Math.min(result.daysIn, result.daysTotal)} of {result.daysTotal}, {fmtDayShort(e.start_date)} to {fmtDayShort(e.end_date)}</span>
          </div>
          {e.intervention ? <p>{e.intervention}</p> : null}
          <div className="ribbon" style={{ margin: "8px 0 12px" }} role="img" aria-label={`${result.daysIn} of ${result.daysTotal} days done`}>
            <span className="easy" style={{ width: `${(Math.min(result.daysIn, result.daysTotal) / result.daysTotal) * 100}%` }} />
          </div>
          <Result r={result} />
          <form action={endExperiment} className="row" style={{ marginTop: 12 }}>
            <input type="hidden" name="id" value={e.id} />
            <input name="notes" aria-label="Notes" placeholder="How did it go? (optional)" style={{ flex: "1 1 240px", width: "auto" }} />
            <button type="submit" name="status" value="done">{result.finished ? "Mark done" : "Finish early"}</button>
            <button type="submit" name="status" value="stopped" className="quiet">Stop</button>
          </form>
        </section>
      ))}

      <h2>Start an experiment</h2>
      {error ? <p className="notice warn">{error === "title" ? "Give the experiment a name." : "Pick at least one metric to compare."}</p> : null}
      <div className="insights">
        {EXPERIMENT_TEMPLATES.map((t) => (
          <form action={startExperiment} className="panel" key={t.key}>
            <input type="hidden" name="template" value={t.key} />
            <h3>{t.title}</h3>
            <p className="small">{t.intervention}</p>
            <p className="small muted">Compares {t.metrics.map((m) => EXPERIMENT_METRICS[m].label.toLowerCase()).join(", ")}.</p>
            <div className="row">
              <label style={{ margin: 0 }}>Start <input type="date" name="start_date" defaultValue={today} style={{ width: "auto" }} /></label>
              <button type="submit">Start</button>
            </div>
          </form>
        ))}
        <form action={startExperiment} className="panel">
          <input type="hidden" name="template" value="custom" />
          <h3>Your own</h3>
          <div className="field"><label htmlFor="x-title">Name</label><input id="x-title" name="title" placeholder="For example: magnesium before bed" /></div>
          <div className="field"><label htmlFor="x-int">What changes</label><input id="x-int" name="intervention" /></div>
          <fieldset className="chips" style={{ marginBottom: 12 }}>
            <legend className="small muted">Compare</legend>
            {Object.entries(EXPERIMENT_METRICS).map(([k, m]) => (
              <label key={k}><input type="checkbox" name="metrics" value={k} /><span>{m.label}</span></label>
            ))}
          </fieldset>
          <div className="row">
            <label style={{ margin: 0 }}>Start <input type="date" name="start_date" defaultValue={today} style={{ width: "auto" }} /></label>
            <label style={{ margin: 0 }}>Days <input type="number" name="days" min={7} max={28} defaultValue={14} style={{ width: 72 }} /></label>
            <button type="submit">Start</button>
          </div>
        </form>
      </div>

      {past.length ? (
        <>
          <h2>What worked for you</h2>
          {past.map(({ e, result }) => (
            <section className="panel" key={e.id}>
              <div className="chart-head">
                <h3>{e.title}</h3>
                <span className="muted small">{e.status === "stopped" ? "Stopped" : "Done"}, {fmtDayShort(e.start_date)} to {fmtDayShort(e.end_date)}</span>
              </div>
              {e.notes ? <p className="small">{e.notes}</p> : null}
              <Result r={result} />
            </section>
          ))}
        </>
      ) : null}
    </>
  );
}
