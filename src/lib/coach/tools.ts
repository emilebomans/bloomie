// The coach's tools. Everything except propose_change only reads, through your
// own signed-in client (row-level security). propose_change saves nothing: it
// checks the change against the guard and hands it to you to accept.
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, daysBetween } from "../../engine/metrics/dates.ts";
import { num } from "../../engine/shared/format.ts";
import { readinessFor } from "../../engine/metrics/readiness.ts";
import { loadInsightContext, loadResponses } from "../data/insights.ts";
import { evaluate } from "../../engine/insights/engine.ts";
import { loadPredictions } from "../data/predict.ts";
import { activePlan, loadSessions, planZones, sessionWorkout } from "../data/plan.ts";
import { latestZones } from "../data/zones.ts";
import { LIBRARY } from "../../engine/plan/library.ts";
import { blockLines } from "../../engine/plan/describe.ts";
import { fmtRaceTime } from "../../engine/predict/race.ts";
import { capFor, checkChange, type Change, type Check } from "../../engine/guard/guard.ts";
import { guardState } from "./state.ts";
import { mondayOf } from "../../engine/shared/format.ts";
import type { Ctx } from "../../engine/insights/types.ts";

export const TOOLS = [
  { name: "get_overview", description: "Today at a glance: readiness (HRV, resting HR, sleep), fitness/fatigue/form, zones, today's and tomorrow's planned sessions with any morning-rule change, the next race, and the top Insights gaps. Call this first.", input_schema: { type: "object", properties: {} } },
  {
    name: "get_plan",
    description: "Planned sessions between two dates (max 63 days), with ids, types, minutes, TSS, status and steps; plus the plan's weekly targets and phases, and the weekly running-hours cap the safety rules apply.",
    input_schema: { type: "object", properties: { from: { type: "string", description: "YYYY-MM-DD" }, to: { type: "string", description: "YYYY-MM-DD" } }, required: ["from", "to"] },
  },
  {
    name: "get_activities",
    description: "Completed activities between two dates (max 120 days): sport, minutes, km, average HR, TSS, and the athlete's feel/RPE when logged.",
    input_schema: { type: "object", properties: { from: { type: "string" }, to: { type: "string" } }, required: ["from", "to"] },
  },
  {
    name: "get_health",
    description: "Daily health between two dates (max 120 days): HRV, resting HR, sleep hours, Garmin stress, and the athlete's wellness logs (soreness, fatigue, work load, sickness, pain).",
    input_schema: { type: "object", properties: { from: { type: "string" }, to: { type: "string" } }, required: ["from", "to"] },
  },
  { name: "get_insights", description: "All current Insights gap cards (finding, target, research, action, the athlete's response) and every area's status.", input_schema: { type: "object", properties: {} } },
  { name: "get_predictions", description: "Race predictions, fitness/form forecast to the A race, HRV and resting-HR trends, the personal risk model and threshold calibration.", input_schema: { type: "object", properties: {} } },
  { name: "get_library", description: "Workout library keys with names, types, summaries and minutes. Easy and long runs of any length use keys like easy_40, easy_strides_40_6 or long_75. Use 'rest' for a rest day.", input_schema: { type: "object", properties: {} } },
  {
    name: "propose_change",
    description:
      "Propose ONE change to the plan for the athlete to accept or decline. It is checked against the safety rules first; the result says whether it passed and why not. Only passed proposals are shown to the athlete. Kinds: swap (session_id, workout_key), move (session_id, new_date), skip (session_id), add (date, workout_key, slot).",
    input_schema: {
      type: "object",
      properties: {
        kind: { type: "string", enum: ["swap", "move", "skip", "add"] },
        session_id: { type: "integer" },
        workout_key: { type: "string" },
        new_date: { type: "string" },
        date: { type: "string" },
        slot: { type: "string", enum: ["am", "pm", "single"] },
        reason: { type: "string", description: "One sentence, shown to the athlete." },
      },
      required: ["kind", "reason"],
    },
  },
] as const;

export type Proposal = { change: Change; check: Check; status: "pending" | "accepted" | "declined" | "blocked"; note?: string };

const clampRange = (from: string, to: string, max: number) => {
  const f = /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : addDays(to, -14);
  let t = /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : f;
  if (daysBetween(f, t) > max) t = addDays(f, max);
  return [f, t] as const;
};
const r1 = (x: number | null) => (x === null ? null : Math.round(x * 10) / 10);

export class CoachTools {
  private ctx: Ctx | null = null;
  readonly proposals: Proposal[] = [];
  readonly log: { tool: string; input: unknown }[] = [];
  private db: SupabaseClient;
  private today: string;
  constructor(db: SupabaseClient, today: string) {
    this.db = db;
    this.today = today;
  }

  private async insightCtx() {
    this.ctx ??= await loadInsightContext(this.db, this.today);
    return this.ctx;
  }

  async run(name: string, input: Record<string, unknown>): Promise<unknown> {
    this.log.push({ tool: name, input });
    switch (name) {
      case "get_overview":
        return this.overview();
      case "get_plan":
        return this.plan(String(input.from ?? this.today), String(input.to ?? addDays(this.today, 13)));
      case "get_activities":
        return this.activities(String(input.from ?? addDays(this.today, -28)), String(input.to ?? this.today));
      case "get_health":
        return this.health(String(input.from ?? addDays(this.today, -28)), String(input.to ?? this.today));
      case "get_insights":
        return this.insights();
      case "get_predictions":
        return this.predictions();
      case "get_library":
        return LIBRARY.map((w) => ({ key: w.key, name: w.name, type: w.type, group: w.group, summary: w.summary }));
      case "propose_change":
        return this.propose(input);
      default:
        return { error: `Unknown tool ${name}` };
    }
  }

  private async overview() {
    const ctx = await this.insightCtx();
    const r = readinessFor(this.today, ctx.days.map((d) => ({ date: d.date, hrvMs: d.hrv, restingHr: d.rhr, sleepH: d.sleepH })));
    const l = [...ctx.load].reverse()[0];
    const [sessions, zones, events, responses] = await Promise.all([
      loadSessions(this.db, this.today, addDays(this.today, 1)),
      latestZones(this.db),
      this.db.from("events").select("name, date, priority, distance_m, goal_time_s").gte("date", this.today).order("date").limit(3),
      loadResponses(this.db),
    ]);
    const ev = evaluate(ctx, responses);
    return {
      today: this.today,
      readiness: { hrv: r.hrv.value, hrv7dMean: r1(r.hrv.mean7), hrvNormalBand: [r1(r.hrv.bandLow), r1(r.hrv.bandHigh)], hrvStatus: r.hrv.status, restingHr: r.restingHr.value, restingHrVsBaseline: r1(r.restingHr.delta), sleepH: r.sleepH },
      load: l ? { date: l.date, fitnessCTL: r1(l.ctl), fatigueATL: r1(l.atl), formTSB: r1(l.tsb) } : null,
      zones: { ...planZones(zones), note: "LT1 = easy ceiling HR, LTHR = threshold HR, thresholdPace in s/km" },
      sessions: sessions.map((s) => ({ id: s.id, date: s.date, slot: s.slot, type: s.session_type, title: s.title, minutes: s.planned_duration_s ? Math.round(s.planned_duration_s / 60) : null, tss: s.planned_tss, status: s.status, changedByMorningRules: s.rule && s.rule !== "kept" ? s.reason : null })),
      events: events.data ?? [],
      topGaps: ev.cards.filter((c) => c.state !== "dismissed").slice(0, 5).map((c) => ({ key: c.key, severity: c.severity, title: c.title, action: c.chosenAction })),
    };
  }

  private async plan(fromIn: string, toIn: string) {
    const [from, to] = clampRange(fromIn, toIn, 63);
    const [sessions, plan, zones, st] = await Promise.all([loadSessions(this.db, from, to), activePlan(this.db), latestZones(this.db), guardState(this.db, this.today)]);
    const z = planZones(zones);
    const weeks = (plan?.weeks ?? []).filter((w) => w.week_start >= mondayOf(from) && w.week_start <= to);
    return {
      plan: plan ? { name: plan.name, template: plan.template, start: plan.start_date, end: plan.end_date } : null,
      weeks: weeks.map((w) => ({ weekStart: w.week_start, phase: w.phase, targetRunHours: w.hours, targetTss: w.tss, focus: w.focus, runHoursCap: r1(capFor(w.week_start, st)) })),
      runHoursCapWithoutPlan: plan ? undefined : r1(st.recentRunHours * 1.2 + 0.5),
      sessions: sessions.map((s) => {
        const w = sessionWorkout(s);
        return { id: s.id, date: s.date, slot: s.slot, type: s.session_type, title: s.title, minutes: s.planned_duration_s ? Math.round(s.planned_duration_s / 60) : null, tss: s.planned_tss, status: s.status, createdBy: s.created_by, steps: w ? blockLines(w.blocks, z) : [], note: s.reason };
      }),
    };
  }

  private async activities(fromIn: string, toIn: string) {
    const [from, to] = clampRange(fromIn, toIn, 120);
    const { data } = await this.db.from("activities").select("id, local_date, name, sport, duration_s, distance_m, avg_hr, tss, workout_logs(feel, rpe, comments)").gte("local_date", from).lte("local_date", to).order("start_time").limit(150);
    return (data ?? []).map((a: Record<string, unknown>) => {
      const log = Array.isArray(a.workout_logs) ? a.workout_logs[0] : a.workout_logs;
      return { id: a.id, date: a.local_date, name: a.name, sport: a.sport, minutes: Math.round(Number(a.duration_s ?? 0) / 60), km: r1(Number(a.distance_m ?? 0) / 1000), avgHr: num(a.avg_hr), tss: r1(num(a.tss)), log: log ?? null };
    });
  }

  private async health(fromIn: string, toIn: string) {
    const [from, to] = clampRange(fromIn, toIn, 120);
    const [h, l] = await Promise.all([
      this.db.from("daily_health").select("date, hrv_ms, resting_hr, sleep_h, stress_avg").gte("date", from).lte("date", to).order("date"),
      this.db.from("daily_log").select("date, soreness, fatigue, stress, work_load, sleep_quality, illness, pain, notes").gte("date", from).lte("date", to),
    ]);
    const logs = new Map(((l.data ?? []) as { date: string }[]).map((x) => [x.date, x]));
    return ((h.data ?? []) as { date: string; hrv_ms: number | null; resting_hr: number | null; sleep_h: number | null; stress_avg: number | null }[]).map((d) => ({ date: d.date, hrv: num(d.hrv_ms), restingHr: num(d.resting_hr), sleepH: r1(num(d.sleep_h)), stress: num(d.stress_avg), log: logs.get(d.date) ?? null }));
  }

  private async insights() {
    const ctx = await this.insightCtx();
    const ev = evaluate(ctx, await loadResponses(this.db));
    return {
      areas: ev.checks.areas,
      cards: ev.cards.map((c) => ({ key: c.key, area: c.area, severity: c.severity, state: c.state, title: c.title, finding: c.finding, target: c.target, why: c.why, action: c.chosenAction, since: c.since, athleteResponse: c.latest ? { response: c.latest.response, note: c.latest.note, on: c.latest.responded_on } : null })),
    };
  }

  private async predictions() {
    const p = await loadPredictions(this.db, await this.insightCtx());
    const fmt = (x: { seconds: number; low: number; high: number } | null) => (x ? { time: fmtRaceTime(x.seconds), range: `${fmtRaceTime(x.low)} to ${fmtRaceTime(x.high)}` } : null);
    return {
      races: [...p.events.map(({ e, p: pr }) => ({ race: e.name, date: e.date, goal: e.goal_time_s ? fmtRaceTime(e.goal_time_s) : null, ...fmt(pr) })), ...p.standard.map((s) => ({ race: s.label, ...fmt(s.p) }))],
      raceDayForm: p.forecast.verdict,
      forecastEndsOn: p.forecast.to,
      hrvTrendPerWeek: p.hrv.trend ? r1(p.hrv.trend.perWeek) : null,
      restingHrTrendPerWeek: p.rhr.trend ? r1(p.rhr.trend.perWeek) : null,
      riskModel: p.risk.status === "ready" ? { todayChance: r1((p.risk.today ?? 0) * 100), usualChance: r1(p.risk.model.baseRate * 100), strongestSignals: p.risk.signals.slice(0, 3).map((s) => `${s.label}: odds × ${s.oddsPerSd.toFixed(2)} per SD`) } : { status: "learning", days: p.risk.days, badDays: p.risk.events },
      thresholdCalibration: p.calibration.status,
    };
  }

  private async propose(input: Record<string, unknown>) {
    const kind = String(input.kind ?? "");
    const base = { reason: String(input.reason ?? "").slice(0, 300) };
    let c: Change;
    if (kind === "swap") c = { kind, session_id: Number(input.session_id), workout_key: String(input.workout_key ?? ""), ...base };
    else if (kind === "move") c = { kind, session_id: Number(input.session_id), new_date: String(input.new_date ?? ""), ...base };
    else if (kind === "skip") c = { kind, session_id: Number(input.session_id), ...base };
    else if (kind === "add") c = { kind, date: String(input.date ?? ""), workout_key: String(input.workout_key ?? ""), slot: ["am", "pm", "single"].includes(String(input.slot)) ? (input.slot as "am" | "pm" | "single") : "single", ...base };
    else return { passed: false, problems: [`Unknown kind ${kind}`] };
    if (this.proposals.length >= 5) return { passed: false, problems: ["At most 5 proposals per reply."] };
    const check = checkChange(c, await guardState(this.db, this.today));
    if (check.ok) this.proposals.push({ change: c, check, status: "pending" });
    return check.ok ? { passed: true, shownToAthleteAs: check.summary, note: "The athlete sees an Accept / Decline card. Nothing is saved until they accept." } : { passed: false, problems: check.problems, note: "Not shown to the athlete. Explain the rule, or propose something that fits." };
  }
}
