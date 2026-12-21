import Link from "next/link";
import { addDays } from "@/engine/metrics/dates.ts";
import { fmtDuration, fmtHours, fmtKm, fmtMonth, mondayOf, num } from "@/engine/shared/format.ts";
import { FAMILY_LABEL, sportFamily, type SportFamily } from "@/engine/shared/sports.ts";
import { addSplit, intensitySplit, type Split } from "@/engine/shared/intensity.ts";
import { Ribbon } from "@/components/Ribbon.tsx";
import type { SessionRow } from "@/lib/data/plan.ts";
import { COMPLIANCE_LABEL, type Compliance, type Match } from "@/engine/plan/compliance.ts";

export type Act = {
  id: number;
  local_date: string;
  start_time: string;
  name: string | null;
  sport: string;
  duration_s: number | null;
  distance_m: number | null;
  tss: number | null;
  elevation_gain_m: number | null;
  power: string | null;
  /** "manual" for workouts added by hand (Sprint 15). */
  source?: string | null;
};
export type Health = { date: string; hrv_ms: number | null; resting_hr: number | null; sleep_h: number | null };
export type Load = { date: string; ctl: number; atl: number; tsb: number };
export type Lap = { activity_id: number; duration_s: number | null; avg_hr: number | null };

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export type CalendarData = {
  monthStart: string;
  today: string;
  activities: Act[];
  laps: Lap[];
  health: Health[];
  load: Load[];
  bands: { lthr: number; lt1: number };
  sessions?: SessionRow[];
  byPlan?: Map<number, Match>;
  byAct?: Map<number, Match>;
  /** Shown under the header, e.g. recent plan changes with Undo. */
  top?: React.ReactNode;
  /** Availability blocks, shaded on their days (Sprint 12). */
  blocks?: { start: string; end: string; kind: string }[];
  /** Completed bricks: run activity id → bike activity id (Sprint 14). */
  bricks?: Map<number, number>;
  /** Long or hard days ahead, for the fuel badge (Sprint 18). */
  fuelDays?: Set<string>;
};

const SHOWN: Compliance[] = ["done", "partial", "off", "missed"];

export function CalendarView({ monthStart, today, activities, laps, health, load, bands, sessions = [], byPlan = new Map(), byAct = new Map(), top, blocks = [], bricks = new Map(), fuelDays = new Set() }: CalendarData) {
  const nextMonth = addDays(monthStart, 32).slice(0, 7);
  const prevMonth = addDays(monthStart, -1).slice(0, 7);
  const monthEnd = addDays(`${nextMonth}-01`, -1);
  const gridStart = mondayOf(monthStart);
  const gridEnd = addDays(mondayOf(monthEnd), 6);
  const splitOf = new Map<number, Split>();
  for (const a of activities) {
    splitOf.set(a.id, intensitySplit(laps.filter((l) => l.activity_id === a.id), bands.lthr, bands.lt1));
  }
  const healthBy = new Map(health.map((h) => [h.date, h]));
  const loadBy = new Map(load.map((l) => [l.date, l]));
  const weeks: string[][] = [];
  for (let d = gridStart; d <= gridEnd; d = addDays(d, 7)) weeks.push(Array.from({ length: 7 }, (_, i) => addDays(d, i)));

  return (
    <main>
      <div className="page-head">
        <div>
          <h1>{fmtMonth(monthStart)}</h1>
        </div>
        <div className="row">
          <Link className="button quiet" href={`/calendar?m=${prevMonth}`} aria-label="Previous month">Previous</Link>
          <Link className="button quiet" href="/calendar">This month</Link>
          <Link className="button quiet" href={`/calendar?m=${nextMonth}`} aria-label="Next month">Next</Link>
          <Link className="button" href={`/calendar/add?date=${today >= monthStart && today <= monthEnd ? today : monthStart}`}>Add workout</Link>
        </div>
      </div>
      {top ? <div style={{ marginBottom: 12 }}>{top}</div> : null}
      <div className="legend" style={{ marginBottom: 12 }}>
        <span><i style={{ background: "var(--easy)" }} />Easy, under {bands.lt1} bpm</span>
        <span><i style={{ background: "var(--threshold)" }} />Threshold, {bands.lt1} to {bands.lthr} bpm</span>
        <span><i style={{ background: "var(--hard)" }} />Hard, over {bands.lthr} bpm</span>
      </div>
      {sessions.length ? (
        <div className="legend" style={{ marginBottom: 12 }}>
          {SHOWN.map((c) => <span key={c}><i className={`c-${c}`} />{COMPLIANCE_LABEL[c]}</span>)}
          <span><i className="c-planned" />Planned</span>
        </div>
      ) : null}

      <div className="cal">
        {WEEKDAYS.map((d) => (
          <div key={d} className="cal-head">{d}</div>
        ))}
        <div className="cal-head">Week</div>

        {weeks.map((days) => {
          const weekActs = activities.filter((a) => a.local_date >= days[0] && a.local_date <= days[6]);
          const weekPlan = sessions.filter((x) => x.date >= days[0] && x.date <= days[6]);
          return (
            <div className="week" key={days[0]}>
              {days.map((d) => {
                const dayActs = weekActs.filter((a) => a.local_date === d);
                const dayPlan = weekPlan.filter((x) => x.date === d && !byPlan.get(x.id)?.activityId);
                const h = healthBy.get(d);
                const inMonth = d >= monthStart && d <= monthEnd;
                const blocked = blocks.find((b) => b.start <= d && d <= b.end);
                const cls = ["day", inMonth ? "" : "out", d === today ? "today" : "", dayActs.length || dayPlan.length ? "" : "empty", blocked ? "in-block" : ""].filter(Boolean).join(" ");
                return (
                  <div className={cls} key={d} data-date={d >= today ? d : undefined} title={blocked ? `${blocked.kind === "illness" ? "Ill" : blocked.kind === "work" ? "Heavy work" : "Travel"}` : undefined}>
                    <div className="day-top">
                      <Link href={`/metrics/${d}`} className="day-date" aria-label={`Metrics for ${d}`}>
                        <strong>{Number(d.slice(8))}</strong>
                        <span className="mobile-only">{WEEKDAYS[days.indexOf(d)]}</span>
                      </Link>
                      {fuelDays.has(d) && d >= today ? <Link href={`/nutrition?date=${d}`} className="fuel" title="Long or hard day: fuel up" aria-label={`Fuel for ${d}`}>⛽</Link> : null}
                      <Link href={`/calendar/add?date=${d}`} className="day-add" aria-label={`Add a workout on ${d}`} title="Add a workout">+</Link>
                    </div>
                    <div className="day-body">
                      {h && (h.sleep_h || h.hrv_ms || h.resting_hr) ? (
                        <Link href={`/metrics/${d}`} className="day-metrics">
                          {[h.sleep_h ? `Sleep ${Number(h.sleep_h).toFixed(1)} h` : "", h.hrv_ms ? `HRV ${Math.round(Number(h.hrv_ms))}` : "", h.resting_hr ? `RHR ${Math.round(Number(h.resting_hr))}` : ""]
                            .filter(Boolean)
                            .join(", ")}
                        </Link>
                      ) : null}
                      {dayActs.filter((a) => !bricks.has(a.id)).map((a) => {
                        const run = dayActs.find((r) => bricks.get(r.id) === a.id);
                        return run ? <BrickCard key={a.id} bike={a} run={run} /> : <WorkoutCard key={a.id} a={a} split={splitOf.get(a.id)!} match={byAct.get(a.id)} />;
                      })}
                      {dayPlan.filter((x) => !(x.structure?.workout?.brick && dayPlan.some((y) => y.structure?.workout?.sport === "cycling"))).map((x) => {
                        const brick = x.structure?.workout?.sport === "cycling" ? dayPlan.find((y) => y.structure?.workout?.brick) : undefined;
                        return brick ? (
                          <Link key={x.id} href={`/plan/session/${x.id}`} className={`wk planned brick c-${byPlan.get(x.id)?.compliance ?? "planned"}`} title="Brick: run straight off the bike">
                            <div className="t">Brick · {x.title} + {brick.title}</div>
                            <div className="m">{fmtDuration((x.planned_duration_s ?? 0) + (brick.planned_duration_s ?? 0))}{x.planned_tss || brick.planned_tss ? `, ${Math.round(Number(x.planned_tss ?? 0) + Number(brick.planned_tss ?? 0))} TSS` : ""}</div>
                          </Link>
                        ) : (
                          <PlannedCard key={x.id} s={x} c={byPlan.get(x.id)?.compliance ?? "planned"} movable={x.status === "planned" && x.date >= today && !byPlan.get(x.id)?.activityId} />
                        );
                      })}
                    </div>
                  </div>
                );
              })}
              <WeekSummary acts={weekActs} splits={weekActs.map((a) => splitOf.get(a.id)!)} load={lastLoad(loadBy, days, today)} plan={weekPlan} />
            </div>
          );
        })}
      </div>
    </main>
  );
}

function PlannedCard({ s, c, movable }: { s: SessionRow; c: Compliance; movable?: boolean }) {
  return (
    <Link href={`/plan/session/${s.id}`} className={`wk planned c-${c}`} title={movable ? `${COMPLIANCE_LABEL[c]}. Drag to another day to move it.` : COMPLIANCE_LABEL[c]} draggable={movable ? true : undefined} data-session-id={movable ? s.id : undefined}>
      <div className="t">{s.slot !== "single" ? `${s.slot.toUpperCase()} · ` : ""}{s.title ?? s.session_type}</div>
      <div className="m">
        {[s.planned_duration_s ? fmtDuration(s.planned_duration_s) : "", s.planned_tss ? `${Math.round(s.planned_tss)} TSS` : "", c === "missed" ? "missed" : c === "skipped" ? "skipped" : s.rule && s.rule !== "kept" ? "adjusted" : ""]
          .filter(Boolean)
          .join(", ")}
      </div>
    </Link>
  );
}

function BrickCard({ bike, run }: { bike: Act; run: Act }) {
  return (
    <Link href={`/activity/${bike.id}`} className="wk bike brick" title="Brick: ride and run within 15 min">
      <div className="t">Brick · ride + run</div>
      <div className="m">{fmtDuration(num(bike.duration_s))} + {fmtDuration(num(run.duration_s))}{run.distance_m ? `, run ${fmtKm(num(run.distance_m))}` : ""}</div>
    </Link>
  );
}

function WorkoutCard({ a, split, match }: { a: Act; split: Split; match?: Match }) {
  const fam = sportFamily(a.sport);
  return (
    <Link href={`/activity/${a.id}`} className={`wk ${fam}${match ? ` c-${match.compliance}` : ""}`} title={match ? `${COMPLIANCE_LABEL[match.compliance]}${match.ratio ? `, ${Math.round(match.ratio * 100)}% of plan` : ""}` : a.source === "manual" ? "Added by hand" : undefined}>
      <div className="t">{a.source === "manual" ? "✎ " : ""}{a.name ?? FAMILY_LABEL[fam]}</div>
      <div className="m">
        {[fmtDuration(num(a.duration_s)), fmtKm(num(a.distance_m)), a.tss !== null ? `${Math.round(Number(a.tss))} TSS` : ""].filter(Boolean).join(", ")}
      </div>
      <Ribbon split={split} />
    </Link>
  );
}

function WeekSummary({ acts, splits, load, plan = [] }: { acts: Act[]; splits: Split[]; load: Load | null; plan?: SessionRow[] }) {
  const planSec = plan.filter((x) => x.status !== "skipped").reduce((s, x) => s + (x.planned_duration_s ?? 0), 0);
  const planTss = plan.filter((x) => x.status !== "skipped").reduce((s, x) => s + (x.planned_tss ?? 0), 0);
  const totals = { dur: 0, dist: 0, tss: 0, elev: 0, kj: 0 };
  const byFam = new Map<SportFamily, number>();
  for (const a of acts) {
    const d = Number(a.duration_s ?? 0);
    totals.dur += d;
    totals.dist += Number(a.distance_m ?? 0);
    totals.tss += Number(a.tss ?? 0);
    totals.elev += Number(a.elevation_gain_m ?? 0);
    if (a.power) totals.kj += (Number(a.power) * Number(a.duration_s ?? 0)) / 1000;
    const f = sportFamily(a.sport);
    byFam.set(f, (byFam.get(f) ?? 0) + d);
  }
  const split = splits.reduce(addSplit, { easy: 0, threshold: 0, hard: 0 });
  const maxFam = Math.max(1, ...byFam.values());
  return (
    <aside className="week-sum" aria-label="Week summary">
      {load ? (
        <div className="pmc">
          <span>Fitness<strong>{Math.round(Number(load.ctl))}</strong></span>
          <span>Fatigue<strong>{Math.round(Number(load.atl))}</strong></span>
          <span>Form<strong>{Math.round(Number(load.tsb))}</strong></span>
        </div>
      ) : null}
      {acts.length ? (
        <>
          <div className="big" style={{ marginTop: 10 }}>{fmtHours(totals.dur)}</div>
          <Ribbon split={split} />
          <div className="bars">
            {[...byFam.entries()].map(([f, s]) => (
              <div key={f}>
                <span>{FAMILY_LABEL[f]}</span>
                <b style={{ width: `${(s / maxFam) * 100}%`, background: `var(--${f})` }} />
                <span style={{ textAlign: "right" }}>{fmtHours(s)}</span>
              </div>
            ))}
          </div>
          <dl>
            {totals.dist > 0 ? (<><dt>Distance</dt><dd>{fmtKm(totals.dist)}</dd></>) : null}
            <dt>TSS</dt><dd>{Math.round(totals.tss)}</dd>
            {planSec ? (<><dt>Planned</dt><dd>{fmtHours(planSec)}, {Math.round(planTss)} TSS</dd></>) : null}
            {totals.elev > 0 ? (<><dt>Climb</dt><dd>{Math.round(totals.elev)} m</dd></>) : null}
            {totals.kj > 0 ? (<><dt>Work</dt><dd>{Math.round(totals.kj)} kJ</dd></>) : null}
          </dl>
        </>
      ) : (
        <p className="muted small" style={{ marginTop: 8 }}>{planSec ? `Planned ${fmtHours(planSec)}, ${Math.round(planTss)} TSS` : "No training"}</p>
      )}
    </aside>
  );
}

function lastLoad(loadBy: Map<string, Load>, days: string[], today: string): Load | null {
  for (let i = 6; i >= 0; i--) {
    if (days[i] > today) continue;
    const l = loadBy.get(days[i]);
    if (l) return l;
  }
  return null;
}