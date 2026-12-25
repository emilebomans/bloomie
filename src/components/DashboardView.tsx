import Link from "next/link";
import { StackedBars } from "@/components/viz/StackedBars.tsx";
import { SegmentedBar } from "@/components/viz/SegmentedBar.tsx";
import { familiesPresent, type Week } from "@/engine/shared/analytics.ts";
import { FAMILY_LABEL } from "@/engine/shared/sports.ts";
import { fmtHours } from "@/engine/shared/format.ts";

export const WEEK_RANGES = [
  { key: "12", label: "12 weeks" },
  { key: "26", label: "26 weeks" },
  { key: "52", label: "52 weeks" },
];

const short = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const lab = (d: string) => short.format(new Date(`${d}T00:00:00Z`));

export function DashboardView({ range, weeks, bands }: { range: string; weeks: Week[]; bands: { lthr: number; lt1: number } }) {
  const x = weeks.map((w) => lab(w.start));
  const fams = familiesPresent(weeks, "hours");
  const sum = weeks.reduce(
    (acc, w) => {
      acc.easy += w.split.easy;
      acc.threshold += w.split.threshold;
      acc.hard += w.split.hard;
      for (const f of fams) acc.fam[f] = (acc.fam[f] ?? 0) + w.hours[f];
      acc.tss += w.tss;
      acc.runKm += w.km.run;
      return acc;
    },
    { easy: 0, threshold: 0, hard: 0, fam: {} as Record<string, number>, tss: 0, runKm: 0 },
  );
  const totalH = Object.values(sum.fam).reduce((a, b) => a + b, 0);
  const n = Math.max(1, weeks.length);

  return (
    <main>
      <div className="page-head">
        <div>
          <h1>Dashboard</h1>
          <p className="muted sub">Weekly training, by sport and by intensity.</p>
        </div>
      </div>
      <nav className="filters" aria-label="Date range">
        {WEEK_RANGES.map((r) => (
          <Link key={r.key} href={`/metrics/load?weeks=${r.key}`} aria-current={r.key === range ? "true" : undefined}>{r.label}</Link>
        ))}
      </nav>

      <div className="tiles" style={{ marginBottom: 16 }}>
        <div className="tile"><div className="k">Average per week</div><div className="v">{fmtHours((totalH / n) * 3600)}</div></div>
        <div className="tile"><div className="k">Running per week</div><div className="v">{(sum.runKm / n).toFixed(1)} km</div></div>
        <div className="tile"><div className="k">Training load per week</div><div className="v">{Math.round(sum.tss / n)}</div><div className="d">TSS</div></div>
        <div className="tile"><div className="k">Easy share of time</div><div className="v">{sum.easy + sum.threshold + sum.hard > 0 ? `${Math.round((sum.easy / (sum.easy + sum.threshold + sum.hard)) * 100)}%` : "–"}</div><div className="d">Norwegian method: most time easy</div></div>
      </div>

      <section className="panel">
        <div className="chart-head"><h3>Intensity</h3><span className="muted small">Easy under {bands.lt1} bpm, threshold {bands.lt1} to {bands.lthr}, hard above</span></div>
        <SegmentedBar
          label="Time by intensity"
          parts={[
            { key: "easy", label: "Easy", color: "var(--easy)", value: sum.easy, text: fmtHours(sum.easy) },
            { key: "threshold", label: "Threshold", color: "var(--threshold)", value: sum.threshold, text: fmtHours(sum.threshold) },
            { key: "hard", label: "Hard", color: "var(--hard)", value: sum.hard, text: fmtHours(sum.hard) },
          ]}
        />
        <div style={{ marginTop: 14 }}>
          <StackedBars
            title="Time by intensity per week"
            x={x}
            unit="hours"
            series={[
              { key: "easy", label: "Easy", color: "var(--easy)", values: weeks.map((w) => w.split.easy / 3600) },
              { key: "threshold", label: "Threshold", color: "var(--threshold)", values: weeks.map((w) => w.split.threshold / 3600) },
              { key: "hard", label: "Hard", color: "var(--hard)", values: weeks.map((w) => w.split.hard / 3600) },
            ]}
          />
        </div>
      </section>

      <section className="panel">
        <div className="chart-head"><h3>Time by sport</h3></div>
        <SegmentedBar label="Time by sport" parts={fams.map((f) => ({ key: f, label: FAMILY_LABEL[f], color: `var(--${f})`, value: sum.fam[f] ?? 0, text: fmtHours((sum.fam[f] ?? 0) * 3600) }))} />
        <div style={{ marginTop: 14 }}>
          <StackedBars title="Time by sport per week" x={x} unit="hours" series={fams.map((f) => ({ key: f, label: FAMILY_LABEL[f], color: `var(--${f})`, values: weeks.map((w) => w.hours[f]) }))} />
        </div>
      </section>

      <section className="panel">
        <div className="chart-head"><h3>Running distance per week</h3></div>
        <StackedBars title="Running distance per week" x={x} unit="km" series={[{ key: "km", label: "Running", color: "var(--run)", values: weeks.map((w) => w.km.run) }]} height={170} />
      </section>

      <section className="panel">
        <div className="chart-head"><h3>Training load per week (TSS)</h3></div>
        <StackedBars title="Training load per week" x={x} unit="int" series={[{ key: "tss", label: "TSS", color: "var(--fitness)", values: weeks.map((w) => w.tss) }]} height={170} />
      </section>
      <p className="small muted">Weeks without a .FIT file use the session's average heart rate for intensity, so older weeks are coarser.</p>
    </main>
  );
}
