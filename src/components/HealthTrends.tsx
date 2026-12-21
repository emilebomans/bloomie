// Sprint 17: Metrics → Health trends over 90 days: steps and intensity
// minutes, Body Battery, sleep stages, breathing in sleep, resting HR.
import { LineChart } from "@/components/viz/LineChart.tsx";
import { StackedBars } from "@/components/viz/StackedBars.tsx";
import { intensityMinutes } from "@/engine/metrics/health-ext.ts";

export type TrendRow = {
  date: string;
  steps: number | null;
  im_moderate: number | null;
  im_vigorous: number | null;
  active_kcal: number | null;
  bb_charged: number | null;
  bb_max: number | null;
  bb_min: number | null;
  deep_s: number | null;
  light_s: number | null;
  rem_s: number | null;
  awake_s: number | null;
  resp_sleep: number | null;
  resting_hr: number | null;
};

const lab = (d: string) => `${Number(d.slice(8))} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(d.slice(5, 7)) - 1]}`;
const avg = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x !== null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};

export function HealthTrends({ rows }: { rows: TrendRow[] }) {
  if (!rows.some((r) => r.steps !== null || r.deep_s !== null)) return null;
  const x = rows.map((r) => lab(r.date));
  const h = (s: number | null) => (s === null ? 0 : s / 3600);
  const last30 = rows.slice(-30);
  const steps30 = avg(last30.map((r) => r.steps));
  const im7 = rows.slice(-7).reduce((s, r) => s + (intensityMinutes(r) ?? 0), 0);
  return (
    <section className="panel" aria-label="Trends" style={{ margin: "16px 0" }}>
      <div className="chart-head">
        <h3>Last 90 days</h3>
        <span className="small muted">
          {steps30 !== null ? `${Math.round(steps30).toLocaleString("en-GB")} steps a day (30 days)` : ""}
          {` · ${im7} intensity minutes this week (WHO: 150)`}
        </span>
      </div>
      <StackedBars title="Steps a day" x={x} series={[{ key: "steps", label: "Steps", color: "var(--run)", values: rows.map((r) => r.steps ?? 0) }]} height={130} unit="int" refLine={{ value: 10000, label: "10,000" }} />
      <div style={{ marginTop: 16 }}>
        <LineChart
          title="Body Battery: charged overnight, and the day's high and low"
          x={x}
          series={[
            { key: "charged", label: "Charged", color: "var(--easy)", values: rows.map((r) => r.bb_charged) },
            { key: "max", label: "High", color: "var(--fitness)", values: rows.map((r) => r.bb_max) },
            { key: "min", label: "Low", color: "var(--fatigue)", values: rows.map((r) => r.bb_min) },
          ]}
          height={170}
          unit="int"
          table={false}
        />
      </div>
      <div style={{ marginTop: 16 }}>
        <StackedBars
          title="Sleep stages (hours)"
          x={x}
          series={[
            { key: "deep", label: "Deep", color: "var(--brand)", values: rows.map((r) => h(r.deep_s)) },
            { key: "rem", label: "REM", color: "var(--focus)", values: rows.map((r) => h(r.rem_s)) },
            { key: "light", label: "Light", color: "var(--easy)", values: rows.map((r) => h(r.light_s)) },
            { key: "awake", label: "Awake", color: "var(--threshold)", values: rows.map((r) => h(r.awake_s)) },
          ]}
          height={160}
          unit="hours"
          refLine={{ value: 7, label: "7 h" }}
        />
      </div>
      <div style={{ marginTop: 16 }}>
        <LineChart
          title="Breathing in sleep (breaths a minute) and resting HR"
          x={x}
          series={[
            { key: "resp", label: "Breathing in sleep", color: "var(--focus)", values: rows.map((r) => r.resp_sleep) },
            { key: "rhr", label: "Resting HR ÷ 4", color: "var(--hard)", values: rows.map((r) => (r.resting_hr === null ? null : r.resting_hr / 4)) },
          ]}
          height={150}
          unit="dec1"
          table={false}
        />
        <p className="small muted" style={{ margin: "4px 0 0" }}>A rise of 1 breath a minute above your normal often comes a day or two before a cold; Today now counts it in readiness.</p>
      </div>
    </section>
  );
}
