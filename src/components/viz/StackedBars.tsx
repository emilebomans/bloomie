"use client";
// Stacked columns from one baseline: <=24px wide, 2px surface gap between
// segments, 4px rounded top on the topmost segment. Each bar is its own hover
// and focus target; legend above for 2+ series; table view below.
import { useRef, useState } from "react";
import { useWidth } from "./LineChart.tsx";

export type BarSeries = { key: string; label: string; color: string; values: number[] };

type Props = {
  title: string;
  x: string[];
  series: BarSeries[];
  height?: number;
  unit: "hours" | "int" | "km";
  xTicks?: number;
  refLine?: { value: number; label: string };
};

const DEFAULT_W = 760;
const PAD = { l: 48, r: 14, t: 10, b: 26 };

export function StackedBars({ title, x, series, height = 200, unit, xTicks = 5, refLine }: Props) {
  const format = (v: number) => fmtUnit(v, unit);
  const ref = useRef<HTMLElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const W = useWidth(ref);
  const n = x.length;
  const totals = x.map((_, i) => series.reduce((a, s) => a + (s.values[i] ?? 0), 0));
  const max = Math.max(...totals, refLine?.value ?? 0);
  if (!n || max <= 0) return <p className="muted small">Nothing to show for {title.toLowerCase()} in this range.</p>;
  const hi = max * 1.08;
  const slot = (W - PAD.l - PAD.r) / n;
  const bw = Math.min(24, slot * 0.66);
  const cx = (i: number) => PAD.l + slot * i + slot / 2;
  const sy = (v: number) => height - PAD.b - (v / hi) * (height - PAD.t - PAD.b);
  const ticks = niceTicksFrom0(hi, 4);
  const xIdx = Array.from({ length: Math.min(xTicks, n) }, (_, k) => Math.round((k / Math.max(1, Math.min(xTicks, n) - 1)) * (n - 1)));

  return (
    <figure className="viz" style={{ margin: 0 }} ref={ref}>
      {series.length > 1 ? (
        <div className="viz-legend" aria-hidden="true">
          {series.map((s) => (
            <span key={s.key}><span className="key box" style={{ background: s.color }} />{s.label}</span>
          ))}
        </div>
      ) : null}
      <svg viewBox={`0 0 ${W} ${height}`} role="img" aria-label={title} onPointerLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line className="grid" x1={PAD.l} x2={W - PAD.r} y1={sy(t)} y2={sy(t)} />
            <text x={PAD.l - 8} y={sy(t) + 4} textAnchor="end">{format(t)}</text>
          </g>
        ))}
        {x.map((_, i) => {
          let base = 0;
          const segs = series
            .map((s) => ({ s, v: s.values[i] ?? 0 }))
            .filter((p) => p.v > 0);
          return (
            <g
              key={i}
              tabIndex={0}
              role="img"
              aria-label={`${x[i]}: ${segs.map((p) => `${p.s.label} ${format(p.v)}`).join(", ") || "none"}`}
              onPointerEnter={() => setHover(i)}
              onPointerDown={() => setHover(i)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
              opacity={hover === null || hover === i ? 1 : 0.55}
            >
              <rect x={cx(i) - slot / 2} y={PAD.t} width={slot} height={height - PAD.t - PAD.b} fill="transparent" />
              {segs.map((p, k) => {
                const y0 = sy(base);
                base += p.v;
                const y1 = sy(base);
                const top = k === segs.length - 1;
                const gap = k > 0 ? 2 : 0;
                const h = Math.max(0, y0 - y1 - gap);
                return top ? (
                  <path key={p.s.key} d={roundedTop(cx(i) - bw / 2, y1, bw, h, Math.min(4, h, bw / 2))} fill={p.s.color} transform={`translate(0 ${-gap})`} />
                ) : (
                  <rect key={p.s.key} x={cx(i) - bw / 2} y={y1} width={bw} height={h} fill={p.s.color} transform={`translate(0 ${-gap})`} />
                );
              })}
            </g>
          );
        })}
        {refLine ? (
          <g pointerEvents="none">
            <line className="ref" x1={PAD.l} x2={W - PAD.r} y1={sy(refLine.value)} y2={sy(refLine.value)} />
            <text x={PAD.l + 6} y={sy(refLine.value) - 5} textAnchor="start">{refLine.label}</text>
          </g>
        ) : null}
        {xIdx.map((i) => (
          <text key={i} x={cx(i)} y={height - 6} textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"}>{x[i]}</text>
        ))}
      </svg>
      {hover !== null ? (
        <div className="viz-tip" style={{ left: `${Math.min(Math.max((cx(hover) / W) * 100, 8), 70)}%`, top: 8 }} role="status">
          <div className="h">{x[hover]}</div>
          {series.length > 1 ? (
            <div className="r"><b>{format(totals[hover])}</b><span>Total</span></div>
          ) : null}
          {series.map((s) =>
            (s.values[hover] ?? 0) > 0 ? (
              <div className="r" key={s.key}><i style={{ background: s.color }} /><b>{format(s.values[hover])}</b><span>{s.label}</span></div>
            ) : null,
          )}
        </div>
      ) : null}
      <details className="viz-table">
        <summary>Show as table</summary>
        <div className="table-wrap">
          <table>
            <thead><tr><th></th>{series.map((s) => <th key={s.key}>{s.label}</th>)}{series.length > 1 ? <th>Total</th> : null}</tr></thead>
            <tbody>
              {x.map((lab, i) => (
                <tr key={i}>
                  <td>{lab}</td>
                  {series.map((s) => <td key={s.key}>{s.values[i] ? format(s.values[i]) : ""}</td>)}
                  {series.length > 1 ? <td>{format(totals[i])}</td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

function roundedTop(x: number, y: number, w: number, h: number, r: number): string {
  if (h <= 0) return "";
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

function niceTicksFrom0(hi: number, count: number): number[] {
  const raw = hi / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => hi / s <= count + 1) ?? raw;
  const out: number[] = [];
  for (let t = 0; t <= hi + 1e-9; t += step) out.push(Math.round(t * 1e6) / 1e6);
  return out;
}

export function fmtUnit(v: number, unit: Props["unit"]): string {
  if (unit === "hours") {
    const m = Math.round(v * 60);
    return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}`;
  }
  if (unit === "km") return `${v.toFixed(v < 10 ? 1 : 0)} km`;
  return (Math.round(v) || 0).toLocaleString("en-GB");
}
