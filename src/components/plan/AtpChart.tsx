// Annual training plan: planned against completed per week, coloured by phase.
import { PHASES, phaseLabel, type PlanWeek } from "@/engine/plan/generator.ts";
import { fmtDayShort } from "@/engine/shared/format.ts";

export type AtpWeek = PlanWeek & { doneHours: number; doneTss: number };

const W = 760;
const H = 230;
const P = { l: 36, r: 8, t: 14, b: 34 };

export function AtpChart({ weeks, metric, today, eventDate }: { weeks: AtpWeek[]; metric: "hours" | "tss"; today: string; eventDate: string | null }) {
  if (!weeks.length) return null;
  const plannedOf = (w: AtpWeek) => (metric === "hours" ? w.hours : w.tss);
  const doneOf = (w: AtpWeek) => (metric === "hours" ? w.doneHours : w.doneTss);
  const max = Math.max(1, ...weeks.map((w) => Math.max(plannedOf(w), doneOf(w)))) * 1.1;
  const iw = W - P.l - P.r;
  const ih = H - P.t - P.b;
  const slot = iw / weeks.length;
  const bw = Math.max(4, Math.min(26, slot * 0.7));
  const x = (i: number) => P.l + i * slot + (slot - bw) / 2;
  const y = (v: number) => P.t + ih - (v / max) * ih;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => (max / 1.1) * f);
  const color = (p: string) => PHASES.find((x) => x.key === p)?.color ?? "var(--other)";
  const unit = metric === "hours" ? "h" : "TSS";
  const todayI = weeks.findIndex((w) => today >= w.week_start && today < addDaysLocal(w.week_start, 7));
  const label = (i: number) => weeks.length <= 16 || i % 2 === 0;

  return (
    <figure style={{ margin: 0 }}>
      <svg viewBox={`0 0 ${W} ${H}`} className="atp" role="img" aria-label={`Planned and completed ${metric === "hours" ? "running hours" : "TSS"} for ${weeks.length} weeks, coloured by phase.`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={P.l} x2={W - P.r} y1={y(t)} y2={y(t)} stroke="var(--line)" />
            <text x={P.l - 6} y={y(t) + 4} textAnchor="end">{metric === "hours" ? t.toFixed(t < 10 ? 1 : 0) : Math.round(t)}</text>
          </g>
        ))}
        {todayI >= 0 ? <rect x={P.l + todayI * slot} y={P.t} width={slot} height={ih} fill="var(--sunk)" /> : null}
        {weeks.map((w, i) => (
          <g key={w.week_start}>
            <rect x={x(i)} y={y(plannedOf(w))} width={bw} height={Math.max(0, y(0) - y(plannedOf(w)))} rx={2} fill={color(w.phase)} opacity={0.35}>
              <title>{`Week of ${fmtDayShort(w.week_start)}, ${phaseLabel(w.phase)}: planned ${plannedOf(w)} ${unit}, done ${Math.round(doneOf(w) * 10) / 10} ${unit}`}</title>
            </rect>
            {w.week_start <= today && doneOf(w) > 0 ? (
              <rect x={x(i) + bw * 0.25} y={y(doneOf(w))} width={bw * 0.5} height={Math.max(1, y(0) - y(doneOf(w)))} rx={1.5} fill="var(--ink)" />
            ) : null}
            {eventDate && eventDate >= w.week_start && eventDate < addDaysLocal(w.week_start, 7) ? (
              <text x={x(i) + bw / 2} y={P.t + 2} textAnchor="middle" className="flag">★</text>
            ) : null}
            {label(i) ? <text x={x(i) + bw / 2} y={H - P.b + 14} textAnchor="middle">{fmtDayShort(w.week_start)}</text> : null}
          </g>
        ))}
        <text x={P.l} y={H - 4}>{unit} a week{metric === "hours" ? ", running" : ""}</text>
      </svg>
      <div className="legend" style={{ marginTop: 6 }}>
        {PHASES.filter((p) => weeks.some((w) => w.phase === p.key)).map((p) => (
          <span key={p.key}><i style={{ background: p.color, opacity: 0.5 }} />{p.label}</span>
        ))}
        <span><i style={{ background: "var(--ink)" }} />Completed</span>
        {todayI >= 0 ? <span><i style={{ background: "var(--sunk)", border: "1px solid var(--line)" }} />This week</span> : null}
      </div>
    </figure>
  );
}

function addDaysLocal(iso: string, n: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
