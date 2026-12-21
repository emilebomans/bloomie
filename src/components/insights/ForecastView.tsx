import Link from "next/link";
import { addDays, daysBetween } from "@/engine/metrics/dates.ts";
import { fmtDayShort, fmtKm } from "@/engine/shared/format.ts";
import { paceText } from "@/engine/metrics/threshold.ts";
import type { DailyLoad } from "@/engine/metrics/load.ts";
import { fmtRaceTime, type Prediction } from "@/engine/predict/race.ts";
import { daysUntilOutside, type Trend } from "@/engine/predict/forecast.ts";
import { DEFAULT_CS_LT2 } from "@/engine/predict/lactate.ts";
import { MIN_DAYS, MIN_EVENTS } from "@/engine/predict/risk.ts";
import type { Predictions } from "@/lib/data/predict.ts";
import { MiniChart } from "./MiniChart.tsx";

const W = 760;
const H = 240;
const P = { l: 36, r: 10, t: 12, b: 28 };

function LoadForecastChart({ history, ahead, today, raceDate }: { history: DailyLoad[]; ahead: DailyLoad[]; today: string; raceDate: string | null }) {
  const all = [...history, ...ahead];
  if (all.length < 2) return null;
  const vals = all.flatMap((d) => [d.ctl, d.atl, d.tsb]);
  const lo = Math.min(-10, ...vals) - 2;
  const hi = Math.max(10, ...vals) + 2;
  const n = all.length;
  const x = (i: number) => P.l + (i / (n - 1)) * (W - P.l - P.r);
  const y = (v: number) => P.t + (1 - (v - lo) / (hi - lo)) * (H - P.t - P.b);
  const line = (rows: { i: number; v: number }[]) => rows.map((r, k) => `${k ? "L" : "M"}${x(r.i).toFixed(1)},${y(r.v).toFixed(1)}`).join("");
  const split = history.length - 1;
  const series = [
    { key: "ctl", label: "Fitness", color: "var(--fitness)" },
    { key: "atl", label: "Fatigue", color: "var(--fatigue)" },
    { key: "tsb", label: "Form", color: "var(--form)" },
  ] as const;
  const raceI = raceDate ? all.findIndex((d) => d.date === raceDate) : -1;
  const ticks = [0, Math.floor(n / 3), Math.floor((2 * n) / 3), n - 1];
  return (
    <figure style={{ margin: 0 }}>
      <svg viewBox={`0 0 ${W} ${H}`} className="atp" role="img" aria-label="Fitness, fatigue and form for the last 6 weeks and, dashed, ahead if the plan is done as planned.">
        <rect x={P.l} y={y(25)} width={W - P.l - P.r} height={Math.max(0, y(5) - y(25))} fill="var(--form)" opacity={0.08} />
        <line x1={P.l} x2={W - P.r} y1={y(0)} y2={y(0)} stroke="var(--line)" />
        {[lo, 0, hi].map((t) => <text key={t} x={P.l - 6} y={y(t) + 4} textAnchor="end">{Math.round(t)}</text>)}
        {series.map((s) => (
          <g key={s.key}>
            <path d={line(history.map((d, i) => ({ i, v: d[s.key] })))} fill="none" stroke={s.color} strokeWidth={2} />
            {ahead.length ? <path d={line([{ i: split, v: history[split]?.[s.key] ?? ahead[0][s.key] }, ...ahead.map((d, i) => ({ i: split + 1 + i, v: d[s.key] }))])} fill="none" stroke={s.color} strokeWidth={2} strokeDasharray="5 4" /> : null}
          </g>
        ))}
        {split >= 0 ? <line x1={x(split)} x2={x(split)} y1={P.t} y2={H - P.b} stroke="var(--muted)" strokeDasharray="2 3" /> : null}
        {raceI >= 0 ? (
          <g>
            <line x1={x(raceI)} x2={x(raceI)} y1={P.t} y2={H - P.b} stroke="var(--brand)" />
            <text x={x(raceI) - 4} y={P.t + 10} textAnchor="end" className="flag">Race</text>
          </g>
        ) : null}
        {ticks.map((i) => <text key={i} x={x(i)} y={H - 8} textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"}>{all[i].date === today ? "Today" : fmtDayShort(all[i].date)}</text>)}
      </svg>
      <div className="legend" style={{ marginTop: 6 }}>
        {series.map((s) => <span key={s.key}><i style={{ background: s.color }} />{s.label}</span>)}
        <span><i style={{ background: "var(--form)", opacity: 0.25 }} />Form +5 to +25, the usual race-day aim</span>
        <span>Dashed: ahead, if the plan is done as planned</span>
      </div>
    </figure>
  );
}

function PredictionRow({ label, p, goal }: { label: string; p: Prediction | null; goal?: number | null }) {
  if (!p) return <tr><td>{label}</td><td colSpan={4} className="muted" style={{ textAlign: "left" }}>Needs a threshold estimate or a recent 5K or longer effort</td></tr>;
  return (
    <tr>
      <td>{label}</td>
      <td><strong>{fmtRaceTime(p.seconds)}</strong></td>
      <td className="muted">{fmtRaceTime(p.low)} to {fmtRaceTime(p.high)}</td>
      <td>{paceText(p.distanceM / p.seconds)}</td>
      <td style={{ textAlign: "left", whiteSpace: "normal" }} className="small">
        {p.methods.map((m) => `${m.label}: ${fmtRaceTime(m.seconds)} (${m.detail})`).join(" · ")}
        {goal ? <span className={goal >= p.seconds ? "better" : "worse"}> · Goal {fmtRaceTime(goal)}: {goal >= p.low ? (goal >= p.seconds ? "within reach" : "a stretch, inside the range") : "faster than the range"}</span> : null}
      </td>
    </tr>
  );
}

function trendText(name: string, unit: string, t: Trend | null, band: [number, number] | null, today: string, goodUp: boolean) {
  if (!t) return `${name}: not enough nights for a trend (needs 14 of the last 28).`;
  const dir = Math.abs(t.perWeek) < 0.3 ? "flat" : t.perWeek > 0 ? "rising" : "falling";
  let s = `${name} 7-day mean ${Math.round(t.now)} ${unit}, ${dir}${dir === "flat" ? "" : ` about ${Math.abs(t.perWeek).toFixed(1)} ${unit} a week`}.`;
  if (band) {
    const out = daysUntilOutside(t, band[0], band[1], today);
    if (out !== null) s += ` At this rate it leaves your normal range (${Math.round(band[0])} to ${Math.round(band[1])}) in about ${out} days${(t.perWeek > 0) === goodUp ? ", in the good direction" : ""}.`;
    else s += ` It stays inside your normal range for the next 2 weeks.`;
  }
  if (t.r2 < 0.3) s += " The trend is weak (day-to-day noise dominates).";
  return s;
}

export function ForecastView({ d, today }: { d: Predictions; today: string }) {
  const f = d.forecast;
  const hrvChart = d.hrv.trend ? { kind: "line" as const, fmt: "int" as const, labels: d.hrv.trend.projected.map((p) => fmtDayShort(p.date)), values: d.hrv.trend.projected.map((p) => Math.round(p.value)), band: d.hrv.band ?? undefined } : null;
  return (
    <>
      <h2>Race predictions</h2>
      <div className="panel table-wrap">
        <table>
          <thead><tr><th>Race</th><th>Prediction</th><th>Range</th><th>Pace</th><th style={{ textAlign: "left" }}>How</th></tr></thead>
          <tbody>
            {d.events.map(({ e, p }) => <PredictionRow key={e.id} label={`${e.name}, ${fmtKm(e.distance_m)} (${fmtDayShort(e.date)})`} p={p} goal={e.goal_time_s} />)}
            {d.standard.map((s) => <PredictionRow key={s.label} label={s.label} p={s.p} />)}
          </tbody>
        </table>
      </div>
      <p className="small muted">
        Critical speed: the CS model up to 5 km, then the share of CS falls to about 85% for the marathon, the average of 25,000 recreational marathoners (Smyth and Muniz-Pumares, 2020; about 8% error). Best effort: your nearest recent 5K-or-longer effort, scaled with Riegel's exponent 1.06. Predictions assume race fitness today, a flat course and good pacing.
      </p>

      <h2>Fitness, fatigue and form ahead</h2>
      <section className="panel">
        <LoadForecastChart history={f.history} ahead={f.ahead} today={today} raceDate={f.event?.date ?? null} />
        <p className="small" style={{ marginBottom: 0 }}>
          {!f.planned ? <>No planned sessions ahead, so this shows what rest does. <Link href="/plan">Make a plan</Link> to see where it takes you. </> : null}
          {f.event && f.verdict ? (
            <>
              On {f.event.name} ({fmtDayShort(f.event.date)}, in {daysBetween(today, f.event.date)} days): fitness {Math.round(f.verdict.ctl)}, form {f.verdict.tsb > 0 ? "+" : ""}{Math.round(f.verdict.tsb)}.{" "}
              {f.verdict.verdict === "fresh" ? "Fresh and inside the usual race-day aim." : f.verdict.verdict === "tired" ? "Still tired on race day: a longer taper would help." : "Very fresh: some fitness may be lost to a taper that long."}
            </>
          ) : f.event ? null : <>Add a race under <Link href="/plan">Plan</Link> for a race-day verdict.</>}
        </p>
      </section>

      <h2>Recovery trends</h2>
      <div className="split-even" style={{ marginTop: 0 }}>
        <section className="panel">
          <h3>HRV</h3>
          <p className="small">{trendText("HRV", "ms", d.hrv.trend, d.hrv.band, today, true)}</p>
          {hrvChart ? <MiniChart chart={hrvChart} title="HRV projected 14 days" /> : null}
        </section>
        <section className="panel">
          <h3>Resting HR</h3>
          <p className="small">{trendText("Resting HR", "bpm", d.rhr.trend, d.rhr.baseline !== null ? [d.rhr.baseline - 3, d.rhr.baseline + 3] : null, today, false)}</p>
          {d.rhr.trend ? <MiniChart chart={{ kind: "line", fmt: "int", labels: d.rhr.trend.projected.map((p) => fmtDayShort(p.date)), values: d.rhr.trend.projected.map((p) => Math.round(p.value)), ref: d.rhr.baseline !== null ? { value: d.rhr.baseline, label: "baseline" } : undefined }} title="Resting HR projected 14 days" /> : null}
        </section>
      </div>

      <h2>Your own risk model</h2>
      <section className="panel">
        {d.risk.status === "learning" ? (
          <>
            <p>
              Still learning: {d.risk.days} days with full data and {d.risk.events} bad days so far. It needs {MIN_DAYS} days and {MIN_EVENTS} bad days before it replaces the fixed thresholds.
            </p>
            <p className="small muted" style={{ marginBottom: 0 }}>
              A bad day is sickness or pain logged on the <Link href={`/metrics/${today}`}>Metrics page</Link>, or a workout you rated weak or very weak. Each log teaches it which of your own signals come first: HRV, resting HR, sleep, load, form or stress.
            </p>
          </>
        ) : (
          <>
            <p>
              Today: <strong>{d.risk.today === null ? "no data yet" : `${Math.round(d.risk.today * 100)}%`}</strong> chance of a bad day in the next 2 days, against {Math.round(d.risk.model.baseRate * 100)}% on a usual day. Learned from {d.risk.model.n} days and {d.risk.model.events} bad days (in-sample AUC {d.risk.model.auc.toFixed(2)}).
            </p>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Signal</th><th>Odds per 1 SD</th><th>1 SD is</th></tr></thead>
                <tbody>
                  {d.risk.signals.map((s) => (
                    <tr key={s.key}><td>{s.label}</td><td className={s.oddsPerSd > 1.2 ? "worse" : s.oddsPerSd < 0.83 ? "better" : "muted"}>× {s.oddsPerSd.toFixed(2)}</td><td>{s.sd.toFixed(1)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="small muted" style={{ marginBottom: 0 }}>Odds above 1 mean that signal going up came before more bad days. When today's chance is at least twice the usual, it counts as a signal in the Insights risk check.</p>
          </>
        )}
      </section>

      <h2>Threshold calibration</h2>
      <section className="panel">
        {d.calibration.status === "learning" ? (
          <p style={{ margin: 0 }}>
            Using the default ratio from the literature: LT2 = critical speed ÷ {DEFAULT_CS_LT2}. With your own lactate readings ({d.calibration.readings} so far) Bloomie fits your curve. It needs {d.calibration.need}. Log them per lap on a workout page.
          </p>
        ) : (
          <>
            <p>
              From {d.calibration.n} readings (R² {d.calibration.r2.toFixed(2)}): LT1 at 2 mmol {paceText(d.calibration.lt1Mps)}, LT2 at 4 mmol {paceText(d.calibration.lt2Mps)}.
              {d.calibration.csLt2 ? ` Your critical speed is ${d.calibration.csLt2.toFixed(2)} times your LT2, against the ${DEFAULT_CS_LT2} default.` : ""}
            </p>
            <p className="small muted" style={{ marginBottom: 0 }}>Fixed 2 and 4 mmol points (Heck et al., 1985). Use these in Settings if they match how sessions feel.</p>
          </>
        )}
      </section>

      <h2>What worked for you</h2>
      <section className="panel">
        {d.worked.length ? (
          <ul className="plain">
            {d.worked.map((w) => (
              <li key={w.metric}>
                <strong>{w.label}:</strong>{" "}
                {w.items.map((i) => `${i.title} (${i.verdict === "better" ? "clear improvement" : i.verdict === "worse" ? "clearly worse" : i.verdict === "noise" ? "no clear change" : "too little data"}${i.d !== null ? `, d ${i.d}` : ""})`).join("; ")}
              </li>
            ))}
          </ul>
        ) : (
          <p style={{ margin: 0 }}>No finished experiments yet. <Link href="/plan/insights?view=experiments">Start one</Link>: results collect here across tests.</p>
        )}
      </section>
      <p className="small muted">Forecast from {fmtDayShort(today)} to {fmtDayShort(f.to)}{f.to > addDays(today, 42) ? "" : " (6 weeks)"}.</p>
    </>
  );
}
