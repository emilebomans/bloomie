// The coach's tools. Everything except propose_change only reads, through your
// own signed-in client (row-level security). propose_change saves nothing: it
// checks the change against the guard and hands it to you to accept.
import { loadEasyAudit } from "../data/easy-audit.ts";
import { paceStr, VERDICT_LABEL } from "../../engine/analysis/easy-audit.ts";
import { TIME_ZONE } from "../env.ts";
import { nutritionDay } from "../data/nutrition-day.ts";
import { findPlaces, locationsOf } from "../nutrition.ts";
import { dishByKey } from "../../engine/nutrition/dishes.ts";
import { rankPlaces } from "../../engine/nutrition/places.ts";
import { clock } from "../../engine/nutrition/timing.ts";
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
import { page } from "../../engine/coach/budget.ts";
import { blockLabel, previewBlock, type NewBlock } from "../data/compiler.ts";
import type { FactKind, Avoid } from "../../engine/coach/memory.ts";
import { WEEKDAY } from "../../engine/coach/memory.ts";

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
    name: "get_more",
    description: "The next page of a tool result that was cut at 2,000 characters. Pass the id and page from the cut note.",
    input_schema: { type: "object", properties: { id: { type: "string" }, page: { type: "integer" } }, required: ["id", "page"] },
  },
  {
    name: "propose_week_change",
    description:
      "For travel, illness or a heavy work week: rebuild the affected days with the plan compiler (what's missing is swapped, key runs moved to free days when the rules allow, illness rests then eases back) and show the athlete the whole result as ONE card to accept. Nothing is saved until they accept.",
    input_schema: {
      type: "object",
      properties: {
        kind: { type: "string", enum: ["travel", "illness", "work"] },
        start: { type: "string", description: "YYYY-MM-DD" },
        end: { type: "string", description: "YYYY-MM-DD, inclusive" },
        missing: { type: "array", items: { type: "string", enum: ["run", "gym", "bike", "pool"] }, description: "For travel: what isn't possible there." },
        note: { type: "string", description: "Short label, e.g. London" },
        reason: { type: "string" },
      },
      required: ["kind", "start", "end", "reason"],
    },
  },
  {
    name: "remember_fact",
    description:
      "Suggest remembering something lasting the athlete told you (a day they can't train, a preference, an injury history, a goal). Creates a 'Remember this?' card; it's stored only if they confirm. For a weekday to keep free, set avoid_weekday (0 Sunday … 6 Saturday) and avoid_slot (pm for evenings, any for the whole day): once confirmed, the plan stops putting sessions there.",
    input_schema: {
      type: "object",
      properties: {
        kind: { type: "string", enum: ["avoid", "preference", "constraint", "goal", "other"] },
        text: { type: "string", description: "One short sentence in the second person, e.g. 'You can't train on Tuesday evenings'." },
        avoid_weekday: { type: "integer" },
        avoid_slot: { type: "string", enum: ["pm", "any"] },
        reason: { type: "string" },
      },
      required: ["kind", "text", "reason"],
    },
  },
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
  {
    name: "get_easy_run_audit",
    description: "Whether the athlete's steady runs of the last 90 days were really easy: heart rate against the easy ceiling, pace against present fitness, and whether the heart-rate reading can be trusted (wrist or strap, stuck on cadence). Verdict, advice and each run. Read-only.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "get_nutrition",
    description: "Food for a day from the training: day type, carbs/protein/fat/fluid targets in g, the eating schedule around sessions, 2–3 rated lunch and dinner options within budget (good/okay/poor with why), what was logged, saved places and the athlete's locations. With 'near' (a location name such as 'office' or 'home') and 'dish' (an option key), also restaurants nearby within budget. Read-only.",
    input_schema: { type: "object", properties: { date: { type: "string", description: "YYYY-MM-DD, default today" }, near: { type: "string" }, dish: { type: "string" }, meal: { type: "string", enum: ["lunch", "dinner"] } } },
  },
] as const;

type Status = "pending" | "accepted" | "declined" | "blocked";
export type WeekProposal = { kind: "week"; block: NewBlock; lines: string[]; problems: string[]; reason: string; status: Status; note?: string };
export type FactProposal = { kind: "fact"; fact: { kind: FactKind; text: string; data: { avoid?: Avoid } | null; key: string }; reason: string; status: Status; note?: string };
export type ChangeProposal = { kind?: "change"; change: Change; check: Check; status: Status; note?: string };
export type Proposal = ChangeProposal | WeekProposal | FactProposal;
export const isWeek = (p: Proposal): p is WeekProposal => p.kind === "week";
export const isFact = (p: Proposal): p is FactProposal => p.kind === "fact";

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
  private kept = new Map<string, string>();
  /** A cut tool result, kept for get_more during this turn. */
  keep(id: string, full: string) {
    this.kept.set(id, full);
  }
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
      case "get_more": {
        const full = this.kept.get(String(input.id ?? ""));
        return full ? page(full, Number(input.page ?? 2)) : { error: `No cut result with id ${String(input.id)} in this reply.` };
      }
      case "propose_week_change":
        return this.proposeWeek(input);
      case "remember_fact":
        return this.rememberFact(input);
      case "get_easy_run_audit": {
        const { runs, ...a } = await loadEasyAudit(this.db, this.today);
        return { ...a, runs: runs.slice(0, 15).map((r) => ({ date: r.date, minutes: Math.round(r.minutes), avg_hr: r.hr, pace: r.speedMps ? paceStr(1000 / r.speedMps) : null, sensor: r.sensor, verdict: VERDICT_LABEL[r.verdict] })) };
      }
      case "get_nutrition":
        return this.nutrition(input);
      default:
        return { error: `Unknown tool ${name}` };
    }
  }

  private async nutrition(input: Record<string, unknown>) {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(input.date ?? "")) ? String(input.date) : this.today;
    const d = await nutritionDay(this.db, date, this.today, TIME_ZONE);
    const opts = (m: "lunch" | "dinner") => ({
      budgetEur: m === "lunch" ? d.settings.lunchMax : d.settings.dinnerMax,
      options: d.meals[m].options.map((r) => ({ key: r.dish.key, dish: r.dish.name, rating: r.rating, why: r.why, carbsG: r.dish.carbs, proteinG: r.dish.protein, fatG: r.dish.fat, priceEur: r.dish.price })),
      avoidToday: d.meals[m].avoid ? { dish: d.meals[m].avoid!.dish.name, why: d.meals[m].avoid!.why } : null,
    });
    const locs = locationsOf(d.settings);
    let nearby: unknown = undefined;
    const want = String(input.near ?? "").toLowerCase();
    const dish = dishByKey(String(input.dish ?? ""));
    if (want && dish) {
      const at = locs.find((l) => l.name.toLowerCase().includes(want) || l.key === want);
      const meal = input.meal === "dinner" ? "dinner" : "lunch";
      const budget = meal === "lunch" ? d.settings.lunchMax : d.settings.dinnerMax;
      if (!at) nearby = { error: `No saved location like "${want}". Known: ${locs.map((l) => l.name).join(", ") || "none"}.` };
      else {
        const r = await findPlaces(this.db, at, dish.search, this.today);
        nearby = r.ok ? rankPlaces(r.places, budget).slice(0, 6).map((p) => ({ name: p.name, address: p.address, price: p.priceLevel, withinBudget: p.fit, openNow: p.openNow, delivery: p.delivery, metres: p.distanceM, maps: p.mapsUrl })) : { error: r.message };
      }
    }
    return {
      date,
      weightKg: d.weight.kg,
      weightAssumed: d.weight.assumed,
      day: { type: d.targets.kind, why: d.targets.why, tomorrow: d.targets.tomorrowKind },
      targets: { carbsG: d.targets.carbs.g, carbsPerKg: d.targets.carbs.perKg, proteinG: d.targets.protein.g, proteinPerMealG: d.targets.protein.perMeal, fatG: d.targets.fat.g, kcal: d.targets.kcal, garminKcal: d.targets.garminKcal, fluidsL: d.targets.fluidsL },
      schedule: d.schedule.map((s) => ({ at: clock(s.atMin), what: s.title, detail: s.detail })),
      lunch: opts("lunch"),
      dinner: opts("dinner"),
      logged: d.logs.map((l) => ({ slot: l.slot, choice: l.choice, dish: l.dish_key, place: l.place_name, carbsG: l.carbs_g })),
      locations: locs.map((l) => l.name),
      lowEnergy: d.energy,
      nearby,
      note: "Targets are starting values from sport-nutrition guidelines; restaurant prices are estimates from Google's price level.",
    };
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
        return { id: s.id, date: s.date, slot: s.slot, type: s.session_type, title: s.title, minutes: s.planned_duration_s ? Math.round(s.planned_duration_s / 60) : null, tss: s.planned_tss, status: s.status, createdBy: s.created_by, steps: w ? blockLines(w.blocks, z, w.sport) : [], note: s.reason };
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

  private async proposeWeek(input: Record<string, unknown>) {
    const kind = String(input.kind ?? "");
    const start = String(input.start ?? "");
    const end = String(input.end ?? start);
    if (!["travel", "illness", "work"].includes(kind) || !/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || end < start) return { passed: false, problems: ["Give kind and start/end dates as YYYY-MM-DD, end on or after start."] };
    if (end < this.today || daysBetween(this.today, start) > 90) return { passed: false, problems: ["Only dates from today to 90 days ahead."] };
    if (this.proposals.length >= 5) return { passed: false, problems: ["At most 5 proposals per reply."] };
    const missing = (Array.isArray(input.missing) ? input.missing : []).map(String).filter((m): m is "run" | "gym" | "bike" | "pool" => ["run", "gym", "bike", "pool"].includes(m));
    const block: NewBlock = { start, end, kind: kind as NewBlock["kind"], missing: kind === "travel" ? missing : [], note: input.note ? String(input.note).slice(0, 80) : null };
    const r = await previewBlock(this.db, block, this.today);
    this.proposals.push({ kind: "week", block, lines: r.lines, problems: r.problems, reason: String(input.reason ?? "").slice(0, 300), status: "pending" });
    return { passed: true, shownToAthleteAs: `${blockLabel(block)} ${start} to ${end}: ${r.lines.length} changes`, changes: r.lines, couldNotFix: r.problems, note: "Shown as one card; every change was checked by the safety rules. Nothing is saved until the athlete accepts." };
  }

  private async rememberFact(input: Record<string, unknown>) {
    const kind = String(input.kind ?? "other") as FactKind;
    const text = String(input.text ?? "").trim().slice(0, 300);
    if (!text) return { passed: false, problems: ["Give the fact as one sentence."] };
    if (this.proposals.length >= 5) return { passed: false, problems: ["At most 5 proposals per reply."] };
    const wd = Number(input.avoid_weekday);
    const avoid: Avoid | undefined = kind === "avoid" && Number.isInteger(wd) && wd >= 0 && wd <= 6 ? { weekday: wd, slot: input.avoid_slot === "pm" ? "pm" : "any" } : undefined;
    if (kind === "avoid" && !avoid) return { passed: false, problems: ["For avoid, give avoid_weekday (0 Sunday … 6 Saturday) and avoid_slot."] };
    const key = avoid ? `avoid:${avoid.weekday}:${avoid.slot}` : `said:${text.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 60)}`;
    this.proposals.push({ kind: "fact", fact: { kind, text, data: avoid ? { avoid } : null, key }, reason: String(input.reason ?? "").slice(0, 300), status: "pending" });
    return { passed: true, shownToAthleteAs: `Remember this? ${text}${avoid ? ` (plan keeps ${WEEKDAY[avoid.weekday]}${avoid.slot === "pm" ? " evenings" : "s"} free)` : ""}`, note: "Stored only if the athlete confirms." };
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
