// Small server-rendered SVG charts. No chart library: these stay fast on a phone.

type Band = { from: number; to: number; color: string };

export type PanelProps = {
  title: string;
  x: number[]; // minutes
  y: (number | null)[];
  color: string;
  height?: number;
  /** Draw larger values lower (pace: faster is up when values are s/km). */
  invert?: boolean;
  format: (v: number) => string;
  bands?: Band[];
  domain?: [number, number];
};

const W = 720;
const PAD = { l: 44, r: 10, t: 8, b: 20 };

export function SeriesPanel({ title, x, y, color, height = 120, invert, format, bands, domain }: PanelProps) {
  const vals = y.filter((v): v is number => v !== null);
  if (vals.length < 2 || x.length < 2) return null;
  let lo = domain?.[0] ?? quantile(vals, 0.02);
  let hi = domain?.[1] ?? quantile(vals, 0.98);
  if (hi - lo < 1e-6) {
    lo -= 1;
    hi += 1;
  }
  const pad = (hi - lo) * 0.08;
  lo -= pad;
  hi += pad;
  const xMax = x[x.length - 1] || 1;
  const sx = (v: number) => PAD.l + (v / xMax) * (W - PAD.l - PAD.r);
  const sy = (v: number) => {
    const t = (Math.min(Math.max(v, lo), hi) - lo) / (hi - lo);
    return invert ? PAD.t + t * (height - PAD.t - PAD.b) : height - PAD.b - t * (height - PAD.t - PAD.b);
  };

  let d = "";
  let pen = false;
  y.forEach((v, i) => {
    if (v === null) {
      pen = false;
      return;
    }
    d += `${pen ? "L" : "M"}${sx(x[i]).toFixed(1)},${sy(v).toFixed(1)}`;
    pen = true;
  });

  const ticks = [lo + (hi - lo) * 0.15, (lo + hi) / 2, hi - (hi - lo) * 0.15];
  const xTicks = niceMinutes(xMax);

  return (
    <figure style={{ margin: 0 }}>
      <figcaption className="chart-title">{title}</figcaption>
      <svg className="chart" viewBox={`0 0 ${W} ${height}`} role="img" aria-label={title}>
        {bands?.map((b, i) => {
          const y1 = sy(invert ? b.from : b.to);
          const y2 = sy(invert ? b.to : b.from);
          return <rect key={i} x={PAD.l} width={W - PAD.l - PAD.r} y={Math.min(y1, y2)} height={Math.abs(y2 - y1)} fill={b.color} opacity={0.13} />;
        })}
        {ticks.map((t, i) => (
          <g key={i}>
            <line className="grid" x1={PAD.l} x2={W - PAD.r} y1={sy(t)} y2={sy(t)} />
            <text x={PAD.l - 6} y={sy(t) + 4} textAnchor="end">{format(t)}</text>
          </g>
        ))}
        {xTicks.map((t) => (
          <text key={t} x={sx(t)} y={height - 4} textAnchor="middle">{t} min</text>
        ))}
        <path d={d} fill="none" stroke={color} strokeWidth={1.6} strokeLinejoin="round" />
      </svg>
    </figure>
  );
}

/** Daily bars with a shaded normal band and a rolling-mean line (HRV). */
export function BandBars({
  title,
  dates,
  values,
  mean,
  bandLow,
  bandHigh,
  highlight,
  format,
}: {
  title: string;
  dates: string[];
  values: (number | null)[];
  mean: (number | null)[];
  bandLow: (number | null)[];
  bandHigh: (number | null)[];
  highlight?: string;
  format: (v: number) => string;
}) {
  const H = 180;
  const all = [...values, ...bandLow, ...bandHigh].filter((v): v is number => v !== null);
  if (all.length < 2) return null;
  const lo = Math.max(0, Math.min(...all) * 0.85);
  const hi = Math.max(...all) * 1.05;
  const n = dates.length;
  const bw = (W - PAD.l - PAD.r) / n;
  const sx = (i: number) => PAD.l + i * bw + bw / 2;
  const sy = (v: number) => H - PAD.b - ((v - lo) / (hi - lo)) * (H - PAD.t - PAD.b);
  const line = (arr: (number | null)[]) => {
    let d = "";
    let pen = false;
    arr.forEach((v, i) => {
      if (v === null) return void (pen = false);
      d += `${pen ? "L" : "M"}${sx(i).toFixed(1)},${sy(v).toFixed(1)}`;
      pen = true;
    });
    return d;
  };
  let band = "";
  const idx = bandLow.map((v, i) => (v !== null && bandHigh[i] !== null ? i : -1)).filter((i) => i >= 0);
  if (idx.length > 1) {
    band = idx.map((i, k) => `${k ? "L" : "M"}${sx(i).toFixed(1)},${sy(bandHigh[i] as number).toFixed(1)}`).join("");
    band += [...idx].reverse().map((i) => `L${sx(i).toFixed(1)},${sy(bandLow[i] as number).toFixed(1)}`).join("") + "Z";
  }
  const ticks = [lo + (hi - lo) * 0.2, (lo + hi) / 2, hi - (hi - lo) * 0.1];
  return (
    <figure style={{ margin: 0 }}>
      <figcaption className="chart-title">{title}</figcaption>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title}>
        {ticks.map((t, i) => (
          <g key={i}>
            <line className="grid" x1={PAD.l} x2={W - PAD.r} y1={sy(t)} y2={sy(t)} />
            <text x={PAD.l - 6} y={sy(t) + 4} textAnchor="end">{format(t)}</text>
          </g>
        ))}
        {band ? <path d={band} fill="var(--easy)" opacity={0.15} /> : null}
        {values.map((v, i) =>
          v === null ? null : (
            <rect
              key={i}
              x={sx(i) - bw * 0.32}
              width={bw * 0.64}
              y={sy(v)}
              height={H - PAD.b - sy(v)}
              rx={1.5}
              fill={dates[i] === highlight ? "var(--brand)" : bandLow[i] !== null && v < (bandLow[i] as number) ? "var(--hard)" : "var(--other)"}
              opacity={dates[i] === highlight ? 1 : 0.7}
            />
          ),
        )}
        <path d={line(mean)} fill="none" stroke="var(--focus)" strokeWidth={2} />
        {[0, Math.floor(n / 2), n - 1].map((i) => (
          <text key={i} x={sx(i)} y={H - 4} textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"}>
            {dates[i]?.slice(5)}
          </text>
        ))}
      </svg>
      <div className="legend" style={{ marginTop: 4 }}>
        <span><i style={{ background: "var(--other)" }} />Nightly value</span>
        <span><i style={{ background: "var(--hard)" }} />Below normal range</span>
        <span><i style={{ background: "color-mix(in srgb, var(--easy) 35%, transparent)" }} />Normal range (60 days)</span>
        <span><i style={{ background: "var(--focus)" }} />7-day average</span>
      </div>
    </figure>
  );
}

function quantile(xs: number[], q: number): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * (s.length - 1))))];
}

function niceMinutes(max: number): number[] {
  const step = max > 120 ? 30 : max > 60 ? 15 : max > 25 ? 10 : 5;
  const out: number[] = [];
  for (let t = step; t < max * 0.97; t += step) out.push(t);
  return out;
}
