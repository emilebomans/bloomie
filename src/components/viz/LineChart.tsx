"use client";
// Line chart on one axis, with a crosshair that snaps to the nearest x and a
// tooltip listing every series. Legend above, table view below.
import { useEffect, useRef, useState } from "react";

export type LineSeries = { key: string; label: string; color: string; values: (number | null)[] };

type Props = {
  title: string;
  x: string[]; // labels, one per point (dates or minutes)
  series: LineSeries[];
  height?: number;
  /** Larger values drawn lower (pace in s/km: faster is up). */
  invert?: boolean;
  /** Formats y values for axis, tooltip and table. */
  unit?: "num" | "pace" | "int" | "dec1";
  refLine?: { value: number; label: string };
  /** Shaded horizontal bands, e.g. HR zones. */
  bands?: { from: number; to: number; color: string }[];
  xTicks?: number;
  table?: boolean;
};

const DEFAULT_W = 760;
const PAD = { l: 48, r: 14, t: 10, b: 26 };

export function fmtValue(v: number, unit: Props["unit"]): string {
  if (unit === "pace") {
    const s = Math.round(v);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  }
  if (unit === "dec1") return (Math.round(v * 10) / 10 || 0).toFixed(1);
  return (Math.round(v) || 0).toLocaleString("en-GB");
}

export function LineChart({ title, x, series, height = 220, invert, unit = "num", refLine, bands, xTicks = 5, table = true }: Props) {
  const ref = useRef<SVGSVGElement>(null);
  const box = useRef<HTMLElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const W = useWidth(box);
  const all = series.flatMap((s) => s.values).filter((v): v is number => v !== null && Number.isFinite(v));
  if (all.length < 2 || x.length < 2) return <p className="muted small">Not enough data for {title.toLowerCase()} yet.</p>;

  let lo = Math.min(...all, refLine?.value ?? Infinity);
  let hi = Math.max(...all, refLine?.value ?? -Infinity);
  if (hi - lo < 1e-6) {
    lo -= 1;
    hi += 1;
  }
  const pad = (hi - lo) * 0.08;
  lo -= pad;
  hi += pad;
  const n = x.length;
  const sx = (i: number) => PAD.l + (n === 1 ? 0 : (i / (n - 1)) * (W - PAD.l - PAD.r));
  const sy = (v: number) => {
    const t = (Math.min(Math.max(v, lo), hi) - lo) / (hi - lo);
    return invert ? PAD.t + t * (height - PAD.t - PAD.b) : height - PAD.b - t * (height - PAD.t - PAD.b);
  };
  const path = (vals: (number | null)[]) => {
    let d = "";
    let pen = false;
    vals.forEach((v, i) => {
      if (v === null || !Number.isFinite(v)) return void (pen = false);
      d += `${pen ? "L" : "M"}${sx(i).toFixed(1)},${sy(v).toFixed(1)}`;
      pen = true;
    });
    return d;
  };
  const yTicks = niceTicks(lo, hi, 4);
  const xIdx = Array.from({ length: Math.min(xTicks, n) }, (_, k) => Math.round((k / Math.max(1, Math.min(xTicks, n) - 1)) * (n - 1)));

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    const px = ((e.clientX - box.left) / box.width) * W;
    const i = Math.round(((px - PAD.l) / (W - PAD.l - PAD.r)) * (n - 1));
    setHover(Math.max(0, Math.min(n - 1, i)));
  };
  const tipLeft = hover !== null ? `${Math.min(Math.max((sx(hover) / W) * 100, 8), 72)}%` : "0";

  return (
    <figure className="viz" style={{ margin: 0 }} ref={box}>
      {series.length > 1 ? (
        <div className="viz-legend" aria-hidden="true">
          {series.map((s) => (
            <span key={s.key}><span className="key" style={{ background: s.color }} />{s.label}</span>
          ))}
        </div>
      ) : null}
      <svg
        ref={ref}
        viewBox={`0 0 ${W} ${height}`}
        role="img"
        aria-label={title}
        tabIndex={0}
        onPointerMove={onMove}
        onPointerDown={onMove}
        onPointerLeave={() => setHover(null)}
        onFocus={() => setHover(n - 1)}
        onBlur={() => setHover(null)}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") setHover((h) => Math.max(0, (h ?? n - 1) - 1));
          if (e.key === "ArrowRight") setHover((h) => Math.min(n - 1, (h ?? 0) + 1));
        }}
      >
        {bands?.map((b, i) => {
          const y1 = sy(b.from);
          const y2 = sy(b.to);
          return <rect key={i} x={PAD.l} width={W - PAD.l - PAD.r} y={Math.min(y1, y2)} height={Math.abs(y2 - y1)} fill={b.color} opacity={0.1} />;
        })}
        {yTicks.map((t) => (
          <g key={t}>
            <line className="grid" x1={PAD.l} x2={W - PAD.r} y1={sy(t)} y2={sy(t)} />
            <text x={PAD.l - 8} y={sy(t) + 4} textAnchor="end">{fmtValue(t, unit)}</text>
          </g>
        ))}
        {xIdx.map((i) => (
          <text key={i} x={sx(i)} y={height - 6} textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"}>{x[i]}</text>
        ))}
        {refLine ? (
          <g>
            <line className="ref" x1={PAD.l} x2={W - PAD.r} y1={sy(refLine.value)} y2={sy(refLine.value)} />
            <text x={PAD.l + 6} y={sy(refLine.value) - 5} textAnchor="start">{refLine.label}</text>
          </g>
        ) : null}
        {series.map((s) => (
          <path key={s.key} d={path(s.values)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        ))}
        {hover !== null ? (
          <g>
            <line className="cross" x1={sx(hover)} x2={sx(hover)} y1={PAD.t} y2={height - PAD.b} />
            {series.map((s) =>
              s.values[hover] !== null && s.values[hover] !== undefined ? (
                <circle key={s.key} cx={sx(hover)} cy={sy(s.values[hover] as number)} r={4} fill={s.color} stroke="var(--panel)" strokeWidth={2} />
              ) : null,
            )}
          </g>
        ) : null}
        <rect x={PAD.l} y={0} width={W - PAD.l - PAD.r} height={height} fill="transparent" />
      </svg>
      {hover !== null ? (
        <div className="viz-tip" style={{ left: tipLeft, top: 8 }} role="status">
          <div className="h">{x[hover]}</div>
          {series.map((s) => (
            <div className="r" key={s.key}>
              <i style={{ background: s.color }} />
              <b>{s.values[hover] === null || s.values[hover] === undefined ? "–" : fmtValue(s.values[hover] as number, unit)}</b>
              <span>{s.label}</span>
            </div>
          ))}
        </div>
      ) : null}
      {table ? (
        <details className="viz-table">
          <summary>Show as table</summary>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th></th>{series.map((s) => <th key={s.key}>{s.label}</th>)}</tr>
              </thead>
              <tbody>
                {x.map((lab, i) => (
                  <tr key={i}>
                    <td>{lab}</td>
                    {series.map((s) => <td key={s.key}>{s.values[i] === null || s.values[i] === undefined ? "" : fmtValue(s.values[i] as number, unit)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      ) : null}
    </figure>
  );
}

export function niceTicks(lo: number, hi: number, count: number): number[] {
  const span = hi - lo;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= count + 1) ?? raw;
  const out: number[] = [];
  for (let t = Math.ceil(lo / step) * step; t <= hi + 1e-9; t += step) out.push(Math.round(t * 1e6) / 1e6);
  return out;
}

/** Tracks the rendered width so text stays at its real pixel size on every screen. */
export function useWidth(ref: React.RefObject<HTMLElement | null>): number {
  const [w, setW] = useState(DEFAULT_W);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setW(Math.max(280, Math.round(el.clientWidth)));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}
