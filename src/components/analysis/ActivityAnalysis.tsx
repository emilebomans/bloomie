// Sprint 11 sections of the activity page: the summary card, reps graded one
// by one, planned against actual time by band, long-session numbers and W′
// balance. Server-rendered.
import Link from "next/link";
import type { ActivityAnalysis } from "@/engine/analysis/analyze.ts";
import type { Grade, IntervalSummary } from "@/engine/analysis/intervals.ts";
import type { Split } from "@/engine/shared/intensity.ts";
import { fmtDuration, fmtNum, fmtPace } from "@/engine/shared/format.ts";
import { SeriesPanel } from "@/components/Charts.tsx";
import type { StoredSummary } from "@/lib/data/analysis.ts";
import { SummaryRefresher } from "./SummaryRefresher.tsx";

const GRADE: Record<Grade, string> = { hit: "Hit", close: "Close", missed: "Missed" };

export function SummaryCard({ id, s, canWrite }: { id: number; s: StoredSummary; canWrite: boolean }) {
  const ai = s.model !== "template";
  return (
    <section className="panel summary-card" aria-label="Summary">
      <div className="chart-head">
        <h3>{s.title}</h3>
        <span className="small muted" title={ai ? `Written by ${s.model} from the facts below; every number was checked against them.` : "Written from the facts by a template."}>
          {ai ? "AI summary, numbers checked" : "Summary"}
        </span>
      </div>
      <p style={{ margin: "6px 0 0" }}>{s.summary}</p>
      {s.note ? <p className="small muted" style={{ margin: "6px 0 0" }}>{s.note}</p> : null}
      {canWrite && !ai ? <SummaryRefresher id={id} /> : null}
    </section>
  );
}

export function AnalysisSections({ x, isRun }: { x: ActivityAnalysis; isRun: boolean }) {
  return (
    <>
      {x.intervals ? <Intervals iv={x.intervals} isRun={isRun} /> : null}
      {x.split.planned && x.split.actual ? <BandsCompare planned={x.split.planned} actual={x.split.actual} /> : null}
      <LongSession x={x} isRun={isRun} />
    </>
  );
}

function Intervals({ iv, isRun }: { iv: IntervalSummary; isRun: boolean }) {
  const graded = iv.reps.some((r) => r.grade);
  const source = iv.method === "detected" || iv.method === "plan-detected" ? "found from changes in pace" : "from the watch's laps";
  return (
    <>
      <h2>Intervals</h2>
      <section className="panel">
        <p style={{ marginTop: 0 }}>
          <strong>{iv.headline}</strong> <span className="small muted">Reps {source}{graded ? ", graded against the plan" : ""}.</span>
        </p>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Rep</th>
                <th>Time</th>
                {isRun ? <th>Distance</th> : null}
                {isRun ? <th>Pace</th> : <th>Power</th>}
                <th>HR</th>
                <th title="HR in the second half of the rep minus the first half">Drift</th>
                {graded ? <th>Target</th> : null}
              </tr>
            </thead>
            <tbody>
              {iv.reps.map((r) => (
                <tr key={r.n}>
                  <td>{r.n}</td>
                  <td>{fmtDuration(r.seconds)}</td>
                  {isRun ? <td>{r.metres ? `${Math.round(r.metres)} m` : ""}</td> : null}
                  {isRun ? <td>{fmtPace(r.speedMps)}</td> : <td>{r.powerW ? `${Math.round(r.powerW)} W` : ""}</td>}
                  <td>{fmtNum(r.hrSettled ?? r.hr)}</td>
                  <td>{r.hrDrift === null ? "" : `${r.hrDrift >= 0 ? "+" : ""}${Math.round(r.hrDrift)}`}</td>
                  {graded ? (
                    <td>
                      {r.grade ? <span className={`g-tag g-${r.grade}`}>{GRADE[r.grade]}</span> : null} <span className="small muted">{r.note}</span>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {graded && iv.reps.some((r) => r.note?.includes("too fast")) ? (
          <p className="small muted" style={{ marginBottom: 0 }}>
            Reps faster than target can mean your zones are out of date. Compare with the threshold estimate in <Link href="/settings">Settings</Link>.
          </p>
        ) : null}
      </section>
    </>
  );
}

function BandsCompare({ planned, actual }: { planned: Split; actual: Split }) {
  const rows: [keyof Split, string][] = [
    ["easy", "Easy (under LT1)"],
    ["threshold", "Threshold (LT1 to LTHR)"],
    ["hard", "Hard (over LTHR)"],
  ];
  return (
    <>
      <h2>Time by band, planned and actual</h2>
      <section className="panel">
        <div className="table-wrap">
          <table>
            <thead><tr><th>Band</th><th>Planned</th><th>Actual</th><th></th></tr></thead>
            <tbody>
              {rows.map(([k, label]) => {
                const diff = actual[k] - planned[k];
                return (
                  <tr key={k}>
                    <td><span className="legend"><span><i style={{ background: `var(--${k})` }} />{label}</span></span></td>
                    <td>{fmtDuration(planned[k])}</td>
                    <td>{fmtDuration(actual[k])}</td>
                    <td className="small muted">{Math.abs(diff) < 60 ? "" : `${diff > 0 ? "+" : "−"}${fmtDuration(Math.abs(diff))}`}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="small muted" style={{ marginBottom: 0 }}>Actual time is from heart rate, which takes about a minute to catch up, so short reps always show less threshold time than planned.</p>
      </section>
    </>
  );
}

function LongSession({ x, isRun }: { x: ActivityAnalysis; isRun: boolean }) {
  const d = x.decoupling;
  const g = x.gap;
  const w = x.wbal;
  const showGap = isRun && g && Math.abs(g.gapSpeedMps - g.avgSpeedMps) / g.avgSpeedMps > 0.01;
  if (!d && !showGap && !w) return null;
  return (
    <>
      <h2>Session analysis</h2>
      <section className="panel">
        <div className="stats">
          {d ? (
            <div className={`stat${d.pct >= 5 ? " warn" : ""}`} title="Output per heartbeat, first half against second half, after a 10-min warm-up. Under 5% is good.">
              <div className="k">Aerobic decoupling ({d.basis === "power" ? "Pw:HR" : "Pa:HR"})</div>
              <div className="v">{d.pct.toFixed(1)}<small>%</small></div>
            </div>
          ) : null}
          {showGap ? (
            <div className="stat" title="Minetti energy-cost curve: what this pace would have been on the flat.">
              <div className="k">Grade-adjusted pace (Bloomie)</div>
              <div className="v">{fmtPace(g!.gapSpeedMps)}<small>/km</small></div>
            </div>
          ) : null}
          {w ? (
            <div className="stat" title="Lowest point of your reserve above critical speed (or power), Skiba model.">
              <div className="k">Lowest W′ balance</div>
              <div className="v">{Math.round(w.minFraction * 100)}<small>%</small></div>
            </div>
          ) : null}
          {w ? (
            <div className="stat">
              <div className="k">Time above {w.basis === "power" ? "CP" : "CS"}</div>
              <div className="v">{fmtDuration(w.secondsAbove)}</div>
            </div>
          ) : null}
        </div>
        {d ? (
          <p className="small muted">
            {d.verdict === "steady" ? "Heart rate held steady against pace, a sign the effort sat well within your aerobic base." : d.verdict === "some drift" ? "Heart rate drifted a little against pace. Heat, low fuel or a pace slightly above easy are the usual causes." : "Heart rate drifted well up against pace: the pace was likely too high for the day, or heat and fuel played a part."}
          </p>
        ) : null}
        {w && w.series.length > 3 ? (
          <SeriesPanel
            title={`W′ balance (% of your reserve above ${w.basis === "power" ? `CP ${Math.round(w.cp)} W` : `CS ${fmtPace(w.cp)}/km`})`}
            x={w.series.map((p) => p.s / 60)}
            y={w.series.map((p) => p.f * 100)}
            color="var(--hard)"
            height={100}
            domain={[0, 100]}
            format={(v) => v.toFixed(0)}
          />
        ) : null}
      </section>
    </>
  );
}
