// Sprint 18: everything Nutrition needs for one day, for the page, Overview,
// the Calendar badge and the coach.
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "../../engine/metrics/dates.ts";
import { num } from "../../engine/shared/format.ts";
import { dayKind, dayTargets, lowEnergy, type DaySession, type Targets } from "../../engine/nutrition/targets.ts";
import { daySchedule, DEFAULT_MEALS, type TimingItem } from "../../engine/nutrition/timing.ts";
import { learnFrom, mealOptions, type Rated } from "../../engine/nutrition/rate.ts";
import type { Meal } from "../../engine/nutrition/dishes.ts";
import { readinessFor } from "../../engine/metrics/readiness.ts";
import { heatFor } from "../weather.ts";
import { currentWeight, dayActivity, daySessions, getNutritionSettings, type NutritionSettings } from "../nutrition.ts";

export const FALLBACK_KG = 70;

export type MealLog = { id: number; slot: string; choice: string; dish_key: string | null; place_name: string | null; carbs_g: number | null; note: string | null };

export type NutritionDay = {
  date: string;
  settings: NutritionSettings;
  weight: { kg: number; from: string; assumed: boolean };
  sessions: DaySession[];
  targets: Targets;
  schedule: TimingItem[];
  meals: Record<Meal, { options: Rated[]; avoid: Rated | null }>;
  logs: MealLog[];
  energy: { flag: boolean; detail: string } | null;
  tempC: number | null;
};

const toNext = (mealMin: number, sessions: DaySession[]) => {
  const after = sessions.filter((s) => s.startMin > mealMin).sort((a, b) => a.startMin - b.startMin)[0];
  return after ? after.startMin - mealMin : null;
};

export async function nutritionDay(db: SupabaseClient, date: string, today: string, timeZone: string): Promise<NutritionDay> {
  const settings = await getNutritionSettings(db);
  const [w, sessions, tomorrow, act, heat, logsRes, histRes] = await Promise.all([
    currentWeight(db, today, settings),
    daySessions(db, date, timeZone),
    daySessions(db, addDays(date, 1), timeZone),
    dayActivity(db, date),
    heatFor(db, date, today, timeZone),
    db.from("meal_logs").select("id, slot, choice, dish_key, place_name, carbs_g, note").eq("date", date).order("created_at"),
    db.from("meal_logs").select("dish_key, choice").gte("date", addDays(today, -60)),
  ]);
  const kg = w.kg ?? FALLBACK_KG;
  const targets = dayTargets({ weightKg: kg, sessions, tomorrow, steps: act.steps, garminKcal: act.kcal, tempC: heat?.tempC ?? null });
  const learned = learnFrom(histRes.error ? [] : ((histRes.data ?? []) as { dish_key: string | null; choice: string }[]));
  const ctx = (meal: Meal) => ({
    meal,
    kind: targets.kind,
    tomorrow: targets.tomorrowKind,
    toNextSessionMin: toNext(DEFAULT_MEALS[meal], sessions),
    targets,
    budget: meal === "lunch" ? settings.lunchMax : settings.dinnerMax,
    avoid: settings.avoid,
  });
  return {
    date,
    settings,
    weight: { kg, from: w.from, assumed: w.kg === null },
    sessions,
    targets,
    schedule: daySchedule(targets, sessions, kg, dayKind(tomorrow)),
    meals: (() => {
      const lunch = mealOptions(ctx("lunch"), learned);
      return { lunch, dinner: mealOptions(ctx("dinner"), learned, lunch.options.map((o) => o.dish.key)) };
    })(),
    logs: logsRes.error ? [] : ((logsRes.data ?? []) as MealLog[]).map((l) => ({ ...l, carbs_g: num(l.carbs_g) })),
    energy: await energyCheck(db, today).catch(() => null),
    tempC: heat?.tempC ?? null,
  };
}

/** The last 14 days of weight, fitness and HRV, for the low-energy prompt. */
async function energyCheck(db: SupabaseClient, today: string) {
  const from = addDays(today, -13);
  const [logs, load, health] = await Promise.all([
    db.from("daily_log").select("date, weight_kg").gte("date", from).lte("date", today),
    db.from("daily_load").select("date, ctl").gte("date", from).lte("date", today).order("date"),
    db.from("daily_health").select("date, hrv_ms, resting_hr, sleep_h").gte("date", addDays(today, -75)).lte("date", today).order("date"),
  ]);
  const hist = ((health.data ?? []) as { date: string; hrv_ms: unknown; resting_hr: unknown; sleep_h: unknown }[]).map((h) => ({ date: h.date, hrvMs: num(h.hrv_ms), restingHr: num(h.resting_hr), sleepH: num(h.sleep_h) }));
  const weight = new Map(((logs.data ?? []) as { date: string; weight_kg: unknown }[]).map((l) => [l.date, num(l.weight_kg)]));
  const ctl = new Map(((load.data ?? []) as { date: string; ctl: unknown }[]).map((l) => [l.date, num(l.ctl)]));
  const days = Array.from({ length: 14 }, (_, i) => addDays(from, i)).map((d) => ({ date: d, weightKg: weight.get(d) ?? null, ctl: ctl.get(d) ?? null, hrvLow: readinessFor(d, hist).hrv.status === "below" }));
  return lowEnergy(days);
}

/** Hard or long days in a range, for the Calendar's fuel badge. */
export async function bigDays(db: SupabaseClient, from: string, to: string): Promise<Set<string>> {
  const { data } = await db.from("plan_sessions").select("date, session_type, planned_duration_s, planned_tss, status").gte("date", from).lte("date", to).neq("status", "skipped");
  const by = new Map<string, DaySession[]>();
  for (const s of (data ?? []) as { date: string; session_type: string; planned_duration_s: unknown; planned_tss: unknown }[]) {
    by.set(s.date, [...(by.get(s.date) ?? []), { title: "", type: s.session_type, startMin: 0, minutes: Math.round((num(s.planned_duration_s) ?? 0) / 60), tss: num(s.planned_tss), done: false }]);
  }
  return new Set([...by].filter(([, ss]) => dayKind(ss) === "hard").map(([d]) => d));
}
