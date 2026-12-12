// Small static chart for an insight card: bars or a line, with a target line
// or a shaded normal band. Server-rendered, no interaction; the numbers are in
// the card text and in the table view below it.
import type { Chart } from "@/engine/insights/types.ts";
import { fmtMeasure } from "@/engine/insights/format.ts";

const W = 320;
const H = 84;
const PAD = { l: 4, r: 4, t: 8, b: 16 };

export function MiniChart({ chart, title, color = "var(--fitness)" }: { chart: Chart; title: string; color?: string }) {
  const vals = chart.values.filter((v): v is number => v !== null && Number.isFinite(v));
  if (vals.length < 2) return null;
  const extra = [chart.ref?.value, ...(chart.band ?? [])].filter((v): v is number => v !== undefined);
  let lo = Math.min(...vals, ...extra);
  let hi = Math.max(...vals, ...extra);
  if (chart.kind === "bars") lo = Math.min(0, lo);
  if (hi - lo < 1e-6) hi = lo + 1;
  const pad = (hi - lo) * 0.08;
  if (chart.kind !== "bars") lo -= pad;
  hi += pad;
  // Pace: faster is up.
  const inv = chart.fmt === "pace";
  const n = chart.values.length;
  const iw = W - PAD.l - PAD.r;
  const ih = H - PAD.t - PAD.b;
  const sy = (v: number) => {
    const t = (v - lo) / (hi - lo);
    return inv ? PAD.t + t * ih : PAD.t + (1 - t) * ih;
  };
  const sx = (i: number) => PAD.l + (n === 1 ? iw / 2 : (i / (n - 1)) * iw);
  const bw = Math.max(2, Math.min(14, iw / n - 2));
  const bx = (i: number) => PAD.l + (i + 0.5) * (iw / n) - bw / 2;

  let d = "";
  let pen = false;
  chart.values.forEach((v, i) => {
    if (v === null) return void (pen = false);
    d += `${pen ? "L" : "M"}${sx(i).toFixed(1)},${sy(v).toFixed(1)}`;
    pen = true;
  });
  const first = chart.labels[0];
  const last = chart.labels[n - 1];
  const summary = `${title}: ${fmtMeasure(vals[0], chart.fmt)} on ${first} to ${fmtMeasure(vals[vals.length - 1], chart.fmt)} on ${last}${chart.ref ? `; target ${chart.ref.label}` : ""}.`;

  return (
    <figure className="mini" style={{ margin: 0 }}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={summary}>
        {chart.band ? (
          <rect x={PAD.l} width={iw} y={Math.min(sy(chart.band[0]), sy(chart.band[1]))} height={Math.abs(sy(chart.band[1]) - sy(chart.band[0]))} fill="var(--easy)" opacity={0.14} />
        ) : null}
        {chart.kind === "bars"
          ? chart.values.map((v, i) =>
              v === null ? null : (
                <rect key={i} x={bx(i)} width={bw} y={Math.min(sy(v), sy(Math.max(lo, 0)))} height={Math.max(1, Math.abs(sy(Math.max(lo, 0)) - sy(v)))} rx={2} fill={color}>
                  <title>{`${chart.labels[i]}: ${fmtMeasure(v, chart.fmt)}`}</title>
                </rect>
              ),
            )
          : (
            <>
              <path d={d} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              {chart.values.map((v, i) => (v === null ? null : <circle key={i} cx={sx(i)} cy={sy(v)} r={n > 30 ? 0 : 2.2} fill={color}><title>{`${chart.labels[i]}: ${fmtMeasure(v, chart.fmt)}`}</title></circle>))}
            </>
          )}
        {chart.ref ? (
          <g>
            <line x1={PAD.l} x2={W - PAD.r} y1={sy(chart.ref.value)} y2={sy(chart.ref.value)} stroke="var(--ref)" strokeWidth={1.5} strokeDasharray="5 4" />
            <text x={W - PAD.r} y={sy(chart.ref.value) - 4} textAnchor="end">{chart.ref.label}</text>
          </g>
        ) : null}
        <text x={PAD.l} y={H - 3}>{first}</text>
        <text x={W - PAD.r} y={H - 3} textAnchor="end">{last}</text>
      </svg>
    </figure>
  );
}
