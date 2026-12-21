import Link from "next/link";
import { LineChart } from "@/components/viz/LineChart.tsx";
import { StackedBars } from "@/components/viz/StackedBars.tsx";
import { rampRates, type LoadRow } from "@/engine/shared/analytics.ts";
import { addDays } from "@/engine/metrics/dates.ts";
import { FAMILY_LABEL, type SportFamily } from "@/engine/shared/sports.ts";
import { fmtDayShort, fmtPace, mondayOf, num } from "@/engine/shared/format.ts";

export const RANGES = [
  { key: "90", label: "90 days", days: 90 },
  { key: "180", label: "6 months", days: 182 },
  { key: "365", label: "1 year", days: 365 },
  { key: "730", label: "2 years", days: 730 },
  { key: "all", label: "All", days: null as number | null },
];

export type Estimate = {
  date: string;
  quality: string;
  lt2_mps: number | null;
  lt1_mps: number | null;
  lthr: number | null;
  lt1_hr: number | null;
  hr_at_12kmh: number | null;
};
export type Lactate = { measured_at: string; mmol: number; pace_s_per_km: number | null; hr: number | null; activity_id: number | null };
export type Vo2Point = { date: string; sport: "run" | "bike"; value: number };

const short = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "2-digit", timeZone: "UTC" });
const lab = (d: string) => short.format(new Date(`${d}T00:00:00Z`));

export function PerformanceView({
  range,
  today,
  load,
  estimates,
  lactate,
  sport = null,
  sports = [],
  vo2 = [],
  vVo2 = { mps: null, date: null },
  levels = null,
  part = "performance",
}: {
  range: string;
  today: string;
  load: LoadRow[];
  estimates: Estimate[];
  lactate: Lactate[];
  sport?: SportFamily | null;
  sports?: SportFamily[];
  vo2?: Vo2Point[];
  vVo2?: { mps: number | null; date: string | null };
  /** Progression levels panel (Sprint 12). */
  levels?: React.ReactNode;
  /** Sprint 16: Metrics → Fitness shows the load chart, Metrics → Performance the rest. */
  part?: "fitness" | "performance";
}) {
  const base = part === "fitness" ? "/metrics/fitness" : "/metrics/performance";
  const sq = sport ? `&sport=${sport}` : "";
  const r = RANGES.find((x) => x.key === range) ?? RANGES[2];
  const from = r.days === null ? load[0]?.date ?? today : addDays(today, -r.days + 1);
  const rows = load.filter((l) => l.date >= from && l.date <= today);
  const ramps = rampRates(load, today);
  const lastRow = rows[rows.length - 1];

  // Daily TSS for short ranges; weekly sums beyond six months so bars stay readable.
  const weeklyTss = (r.days ?? 9999) > 182;
  let tssX: string[] = rows.map((l) => lab(l.date));
  let tssV: number[] = rows.map((l) => Number(l.tss));
  if (weeklyTss) {
    const by = new Map<string, number>();
    for (const l of rows) by.set(mondayOf(l.date), (by.get(mondayOf(l.date)) ?? 0) + Number(l.tss));
    tssX = [...by.keys()].map((d) => lab(d));
    tssV = [...by.values()];
  }

  const est = estimates.filter((e) => e.date >= from && e.quality !== "none");
  const tssPace = (m: number | null) => (m ? 1000 / Number(m) : null);

  return (
    <main>
      <div className="page-head">
        <div>
          <h1>{part === "fitness" ? "Fitness" : "Performance"}</h1>
          <p className="muted sub">{part === "fitness" ? "Fitness is your 42-day training load, fatigue the 7-day load, form the gap between them." : "Thresholds, VO2max, progression levels, lactate and how you respond to training."}</p>
        </div>
      </div>

      {part === "performance" ? levels : null}

      <nav className="filters" aria-label="Date range">
        {RANGES.map((x) => (
          <Link key={x.key} href={`${base}?range=${x.key}${sq}`} aria-current={x.key === r.key ? "true" : undefined}>{x.label}</Link>
        ))}
      </nav>
      {sports.length > 1 ? (
        <nav className="filters" aria-label="Sport">
          <Link href={`${base}?range=${r.key}`} aria-current={!sport ? "true" : undefined}>All sports</Link>
          {sports.map((f) => (
            <Link key={f} href={`${base}?range=${r.key}&sport=${f}`} aria-current={sport === f ? "true" : undefined}>{FAMILY_LABEL[f]}</Link>
          ))}
        </nav>
      ) : null}

      {part === "fitness" ? (
        <>
      <div className="tiles" style={{ marginBottom: 16 }}>
        <Tile k="Fitness (CTL)" v={lastRow ? Math.round(Number(lastRow.ctl)) : null} d={ramps[0].change !== null ? `${signed(ramps[0].change)} this week` : ""} />
        <Tile k="Fatigue (ATL)" v={lastRow ? Math.round(Number(lastRow.atl)) : null} d="" />
        <Tile k="Form (TSB)" v={lastRow ? Math.round(Number(lastRow.tsb)) : null} d={lastRow && Number(lastRow.tsb) < -30 ? "Below −30: high strain" : ""} />
        {ramps.slice(1).map((x) => (
          <Tile key={x.days} k={`Change, ${x.days === 365 ? "12 months" : `${x.days} days`}`} v={x.change === null ? null : x.change} signedV d="" />
        ))}
      </div>
      <p className="small muted" style={{ marginTop: -6 }}>Change is the rise or fall in fitness over that period. A rise of 3 to 5 a week is a steady build; more than 8 risks overload.</p>

      <section className="panel">
        <div className="chart-head"><h3>Fitness, fatigue and form{sport ? `: ${FAMILY_LABEL[sport]}` : ""}</h3>{sport ? <span className="small muted">{FAMILY_LABEL[sport]} sessions only, unweighted</span> : <span className="small muted">All sports; strength counts 30% toward fitness</span>}</div>
        <LineChart
          title="Fitness, fatigue and form"
          x={rows.map((l) => lab(l.date))}
          series={[
            { key: "ctl", label: "Fitness", color: "var(--fitness)", values: rows.map((l) => num(l.ctl)) },
            { key: "atl", label: "Fatigue", color: "var(--fatigue)", values: rows.map((l) => num(l.atl)) },
            { key: "tsb", label: "Form", color: "var(--form)", values: rows.map((l) => num(l.tsb)) },
          ]}
          height={260}
          unit="int"
          refLine={{ value: 0, label: "Form 0" }}
        />
        <div className="chart-head" style={{ marginTop: 18 }}><h3>{weeklyTss ? "Training load per week (TSS)" : "Training load per day (TSS)"}</h3></div>
        <StackedBars title="Training load" x={tssX} series={[{ key: "tss", label: "TSS", color: "var(--fitness)", values: tssV }]} height={150} unit="int" />
      </section>

        </>
      ) : (
        <>
      <h2>VO2max</h2>
      <section className="panel">
        <p className="small muted" style={{ marginTop: 0 }}>
          Garmin&apos;s VO2max estimate after each run or ride. Speed at VO2max is your best 6-minute average in the last 120 days, about how long that pace can be held.
          {vVo2.mps ? <> Now: <strong>{fmtPace(vVo2.mps)}/km</strong> ({(vVo2.mps * 3.6).toFixed(1)} km/h), from {fmtDayShort(String(vVo2.date))}.</> : " No 6-minute effort in the last 120 days."}
        </p>
        {vo2.filter((p) => p.date >= from).length >= 2 ? (
          <LineChart
            title="Garmin VO2max"
            x={[...new Set(vo2.filter((p) => p.date >= from).map((p) => p.date))].map((d) => lab(d))}
            series={(["run", "bike"] as const)
              .filter((s) => vo2.some((p) => p.sport === s && p.date >= from))
              .map((s) => {
                const dates = [...new Set(vo2.filter((p) => p.date >= from).map((p) => p.date))];
                const by = new Map(vo2.filter((p) => p.sport === s).map((p) => [p.date, Number(p.value)]));
                return { key: s, label: s === "run" ? "Run" : "Bike", color: s === "run" ? "var(--fitness)" : "var(--threshold)", values: dates.map((d) => by.get(d) ?? null) };
              })}
            unit="int"
            height={170}
          />
        ) : (
          <p className="small muted">The VO2max chart fills in once the sync or Settings → Sports → Score every activity again has stored the readings.</p>
        )}
      </section>

      <h2>Threshold tracker</h2>
      {est.length >= 2 ? (
        <section className="panel">
          <p className="muted small">Estimated from your own runs each week: critical speed from your best efforts, heart rates from steady running. Faster is up.</p>
          <div className="chart-head"><h3>Paces</h3></div>
          <LineChart
            title="Threshold and easy paces"
            x={est.map((e) => lab(e.date))}
            series={[
              { key: "lt2", label: "Threshold (LT2)", color: "var(--threshold)", values: est.map((e) => tssPace(e.lt2_mps)) },
              { key: "lt1", label: "Easy ceiling (LT1)", color: "var(--easy)", values: est.map((e) => tssPace(e.lt1_mps)) },
            ]}
            invert
            unit="pace"
            height={200}
          />
          <div className="chart-head" style={{ marginTop: 18 }}><h3>Heart rates</h3></div>
          <LineChart
            title="Threshold and easy heart rates"
            x={est.map((e) => lab(e.date))}
            series={[
              { key: "lthr", label: "Threshold HR", color: "var(--threshold)", values: est.map((e) => num(e.lthr)) },
              { key: "lt1hr", label: "Easy ceiling HR", color: "var(--easy)", values: est.map((e) => num(e.lt1_hr)) },
            ]}
            unit="int"
            height={180}
          />
          <div className="chart-head" style={{ marginTop: 18 }}><h3>Heart rate at 12 km/h</h3><span className="muted small">Lower means fitter</span></div>
          <LineChart title="Heart rate at 12 km/h" x={est.map((e) => lab(e.date))} series={[{ key: "hr12", label: "HR at 12 km/h", color: "var(--fitness)", values: est.map((e) => num(e.hr_at_12kmh)) }]} unit="int" height={150} />
        </section>
      ) : (
        <p className="notice">The tracker fills in once runs with .FIT files are loaded and `npm run thresholds` has run. The daily sync then adds a point every day.</p>
      )}

      <h2>Lactate readings</h2>
      {lactate.length ? (
        <div className="panel table-wrap">
          <table>
            <thead><tr><th>Date</th><th>Pace</th><th>Heart rate</th><th>Lactate</th></tr></thead>
            <tbody>
              {lactate.map((l, i) => (
                <tr key={i}>
                  <td>{l.activity_id ? <Link href={`/activity/${l.activity_id}`}>{fmtDayShort(l.measured_at.slice(0, 10))}</Link> : fmtDayShort(l.measured_at.slice(0, 10))}</td>
                  <td>{l.pace_s_per_km ? `${fmtPace(1000 / Number(l.pace_s_per_km))}/km` : ""}</td>
                  <td>{l.hr ? Math.round(Number(l.hr)) : ""}</td>
                  <td>{Number(l.mmol).toFixed(1)} mmol/L</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="muted">No lactate readings yet. Add them per lap on a workout page.</p>
      )}
        </>
      )}
    </main>
  );
}

function Tile({ k, v, d, signedV }: { k: string; v: number | null; d: string; signedV?: boolean }) {
  return (
    <div className="tile">
      <div className="k">{k}</div>
      <div className="v">{v === null ? "–" : signedV ? signed(v) : v}</div>
      {d ? <div className="d">{d}</div> : null}
    </div>
  );
}

function signed(n: number): string {
  const r = Math.round(n * 10) / 10;
  return `${r > 0 ? "+" : ""}${r}`;
}
