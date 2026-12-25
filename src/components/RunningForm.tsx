// Sprint 17: Metrics → Performance → Running form. Month by month cadence,
// ground contact, vertical oscillation and ratio, stride; cadence at 5:00/km
// so faster months don't fake a cadence rise; power per unit of speed as a
// running-economy line; and a ground-contact balance check.
import { LineChart } from "@/components/viz/LineChart.tsx";
import type { FormMonth } from "@/engine/analysis/dynamics.ts";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const lab = (m: string) => `${MON[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`;

export function RunningForm({ months, balance, fatigueRuns }: { months: FormMonth[]; balance: { mean: number; runs: number; flag: boolean } | null; fatigueRuns: { total: number; tiring: number } }) {
  const ms = months.filter((m) => m.runs >= 2);
  if (ms.length < 2) return null;
  const x = ms.map((m) => lab(m.month));
  const last = ms[ms.length - 1];
  const hasPower = ms.some((m) => m.wattsPerMps !== null);
  return (
    <>
      <h2>Running form</h2>
      <section className="panel">
        <p className="small" style={{ marginTop: 0 }}>
          This month: {last.cadence ?? "–"} steps a minute, {last.gct ?? "–"} ms ground contact, {last.vo ?? "–"} cm vertical oscillation, {last.vratio ?? "–"}% vertical ratio, {last.stride ?? "–"} m stride ({last.runs} runs).
          {balance ? <> Ground-contact balance {balance.mean}% left over your last {balance.runs} runs{balance.flag ? <strong className="warn"> – more than 1.5 points off even; worth a look if one side niggles.</strong> : ", close to even."}</> : null}
          {fatigueRuns.total ? <> Form tired late in {fatigueRuns.tiring} of your last {fatigueRuns.total} runs of 30 minutes or more.</> : null}
        </p>
        <LineChart
          title="Cadence (steps a minute): monthly median, and at 5:00/km"
          x={x}
          series={[
            { key: "cad", label: "Median", color: "var(--run)", values: ms.map((m) => m.cadence) },
            { key: "at5", label: "At 5:00/km", color: "var(--brand)", values: ms.map((m) => m.cadenceAt5) },
          ]}
          height={170}
          unit="int"
          table={false}
        />
        <div style={{ marginTop: 16 }}>
          <LineChart
            title="Ground contact (ms)"
            x={x}
            series={[{ key: "gct", label: "Ground contact", color: "var(--fatigue)", values: ms.map((m) => m.gct) }]}
            height={140}
            unit="int"
            table={false}
          />
        </div>
        <div style={{ marginTop: 16 }}>
          <LineChart
            title="Vertical oscillation (cm) and vertical ratio (%)"
            x={x}
            series={[
              { key: "vo", label: "Oscillation, cm", color: "var(--threshold)", values: ms.map((m) => m.vo) },
              { key: "vr", label: "Ratio, %", color: "var(--focus)", values: ms.map((m) => m.vratio) },
            ]}
            height={140}
            unit="dec1"
            table={false}
          />
        </div>
        {hasPower ? (
          <div style={{ marginTop: 16 }}>
            <LineChart
              title="Running economy: watts for each metre a second (lower is better)"
              x={x}
              series={[{ key: "eco", label: "W per m/s", color: "var(--fitness)", values: ms.map((m) => m.wattsPerMps) }]}
              height={140}
              unit="int"
              table={false}
            />
          </div>
        ) : null}
        <p className="small muted" style={{ margin: "8px 0 0" }}>Garmin's averages for each run, medians per month. Cadence at 5:00/km comes from that month's cadence-to-speed line, so it isn't fooled by faster or slower months.</p>
      </section>
    </>
  );
}
