// Sprint 18: Nutrition — day type, targets, timing, dish ratings, options,
// learning, low energy, restaurants within budget.
import { test } from "node:test";
import assert from "node:assert/strict";
import { dayKind, dayTargets, duringCarbs, lowEnergy, type DaySession } from "./nutrition/targets.ts";
import { clock, daySchedule } from "./nutrition/timing.ts";
import { DISHES, dishByKey } from "./nutrition/dishes.ts";
import { learnFrom, mealOptions, rateDish, type MealContext } from "./nutrition/rate.ts";
import { cacheKey, distanceM, fitsBudget, rankPlaces, type Place } from "./nutrition/places.ts";

const S = (o: Partial<DaySession>): DaySession => ({ title: "Easy run", type: "easy", startMin: 7 * 60, minutes: 45, tss: 40, done: false, ...o });

test("day type from the sessions", () => {
  assert.equal(dayKind([]), "rest");
  assert.equal(dayKind([S({ type: "rest" })]), "rest");
  assert.equal(dayKind([S({})]), "easy");
  assert.equal(dayKind([S({ minutes: 65, tss: 55 })]), "moderate");
  assert.equal(dayKind([S({ type: "threshold", minutes: 50 })]), "hard");
  assert.equal(dayKind([S({ type: "easy", minutes: 100, tss: 80 })]), "hard");
});

test("targets scale with weight and the day; very long days go to the top", () => {
  const easy = dayTargets({ weightKg: 70, sessions: [S({})], tomorrow: [], steps: 8000, garminKcal: 2700, tempC: 10 });
  assert.equal(easy.kind, "easy");
  assert.equal(easy.carbs.g, 315); // 4.5 g/kg
  assert.equal(easy.protein.g, 110); // 1.6 g/kg, rounded to 5
  assert.equal(easy.protein.perMeal, 30);
  const long = dayTargets({ weightKg: 70, sessions: [S({ type: "long", minutes: 160, tss: 180 })], tomorrow: [], steps: null, garminKcal: null, tempC: 25 });
  assert.equal(long.carbs.perKg, 9);
  assert.equal(long.carbs.g, 630);
  assert.equal(long.heat, true);
  assert.ok(long.fluidsL > easy.fluidsL + 1.5);
});

test("tomorrow's long run and a big walking day add carbs", () => {
  const base = dayTargets({ weightKg: 70, sessions: [], tomorrow: [], steps: null, garminKcal: null, tempC: null });
  const before = dayTargets({ weightKg: 70, sessions: [], tomorrow: [S({ type: "long", minutes: 120 })], steps: 16000, garminKcal: null, tempC: null });
  assert.equal(base.carbs.perKg, 3.5);
  assert.equal(before.carbs.perKg, 4.5);
  assert.equal(before.tomorrowKind, "hard");
});

test("carbs during: none under 75 min, 30–60 g/h, up to 90 g/h past 2.5 h", () => {
  assert.equal(duringCarbs(60), null);
  assert.deepEqual(duringCarbs(90)?.perHour, [30, 60]);
  assert.deepEqual(duringCarbs(180)?.perHour, [60, 90]);
});

test("schedule: before, during and after around a long session; meals move out of its way", () => {
  const sessions = [S({ title: "Long run", type: "long", startMin: 12 * 60, minutes: 100, tss: 110 })];
  const t = dayTargets({ weightKg: 70, sessions, tomorrow: [], steps: null, garminKcal: null, tempC: null });
  const s = daySchedule(t, sessions, 70, "easy");
  const slots = s.map((x) => x.slot);
  assert.ok(slots.includes("pre") && slots.includes("during"));
  // Lunch moves to just after the run, so it doubles as the recovery meal.
  assert.ok(!slots.includes("after"));
  assert.match(s.find((x) => x.slot === "lunch")!.detail, /recovery meal/);
  const lunch = s.find((x) => x.slot === "lunch")!;
  assert.ok(lunch.atMin <= 12 * 60 - 90 || lunch.atMin >= 12 * 60 + 100 + 20, `lunch at ${clock(lunch.atMin)} clashes`);
  assert.deepEqual(s.map((x) => x.atMin), [...s.map((x) => x.atMin)].sort((a, b) => a - b));
  assert.ok(s.some((x) => x.slot === "bed"), "a hard day gets a protein snack before bed");
});

const ctx = (o: Partial<MealContext> = {}): MealContext => ({
  meal: "dinner",
  kind: "hard",
  tomorrow: "easy",
  toNextSessionMin: null,
  targets: { carbs: { g: 525, low: 420, high: 700, perKg: 7.5 }, protein: { g: 110, perMeal: 30 } },
  budget: 30,
  avoid: [],
  ...o,
});

test("ratings: burger before intervals is poor, poke bowl on a hard day is good", () => {
  const burger = rateDish(dishByKey("burger_fries")!, ctx({ meal: "lunch", toNextSessionMin: 120 }));
  assert.equal(burger.rating, "poor");
  assert.match(burger.why, /heavy/i);
  assert.equal(rateDish(dishByKey("poke_salmon")!, ctx()).rating, "good");
  assert.equal(rateDish(dishByKey("chicken_caesar")!, ctx({ meal: "lunch" })).rating, "poor", "too few carbs on a hard day");
  assert.equal(rateDish(dishByKey("chicken_caesar")!, ctx({ meal: "lunch", kind: "rest" })).rating, "okay");
  assert.equal(rateDish(dishByKey("grain_bowl")!, ctx({ meal: "lunch", kind: "rest", targets: { carbs: { g: 245, low: 210, high: 350, perKg: 3.5 }, protein: { g: 110, perMeal: 30 } } })).rating, "good");
});

test("options: within budget, different cuisines, nothing poor, foods to avoid left out", () => {
  const { options, avoid } = mealOptions(ctx({ meal: "lunch", budget: 15, avoid: ["fish"] }));
  assert.ok(options.length >= 2 && options.length <= 3);
  assert.ok(options.every((o) => o.dish.price <= 15 && o.rating !== "poor" && !(o.dish.contains ?? []).includes("fish")));
  assert.equal(new Set(options.map((o) => o.dish.cuisine)).size, options.length);
  assert.ok(avoid === null || avoid.rating === "poor");
});

test("dinner doesn't repeat lunch's options when it has others", () => {
  const lunch = mealOptions(ctx({ meal: "lunch", budget: 15 }));
  const dinner = mealOptions(ctx(), new Map(), lunch.options.map((o) => o.dish.key));
  assert.ok(dinner.options.every((o) => !lunch.options.some((l) => l.dish.key === o.dish.key)));
});

test("learning: dishes you pick come up more", () => {
  const plain = mealOptions(ctx({ meal: "lunch", budget: 15 }));
  const loser = DISHES.find((d) => d.meals.includes("lunch") && d.price <= 15 && !plain.options.some((o) => o.dish.key === d.key) && rateDish(d, ctx({ meal: "lunch" })).rating === "good");
  assert.ok(loser, "a good dish outside the top 3");
  const learned = learnFrom(Array.from({ length: 3 }, () => ({ dish_key: loser!.key, choice: "suggested" })));
  const after = mealOptions(ctx({ meal: "lunch", budget: 15 }), learned);
  assert.ok(after.options.some((o) => o.dish.key === loser!.key));
  assert.equal(learnFrom([{ dish_key: null, choice: "skipped" }]).size, 0);
});

test("an evening session: the snack before it isn't doubled, dinner is the recovery meal", () => {
  const sessions = [S({ title: "Intervals", type: "threshold", startMin: 18 * 60 + 30, minutes: 65, tss: 85 })];
  const t = dayTargets({ weightKg: 72, sessions, tomorrow: [], steps: null, garminKcal: null, tempC: null });
  const s = daySchedule(t, sessions, 72, "easy");
  assert.equal(s.filter((x) => x.atMin >= 15 * 60 && x.atMin <= 17 * 60).length, 1);
  assert.ok(!s.some((x) => x.slot === "after"));
  assert.match(s.find((x) => x.slot === "dinner")!.detail, /recovery meal/);
});

test("every dish's macros and prices are sane", () => {
  for (const d of DISHES) {
    assert.ok(d.carbs >= 10 && d.carbs <= 160, d.key);
    assert.ok(d.protein >= 10 && d.protein <= 60, d.key);
    assert.ok(d.price > 0 && d.price <= 30, d.key);
    assert.ok(d.meals.length > 0, d.key);
  }
  assert.equal(new Set(DISHES.map((d) => d.key)).size, DISHES.length);
});

test("low energy: weight down, fitness up and HRV low together", () => {
  const days = Array.from({ length: 14 }, (_, i) => ({ date: `2026-12-${String(i + 1).padStart(2, "0")}`, weightKg: i % 2 ? null : 72 - i * 0.12, ctl: 40 + i * 0.4, hrvLow: i >= 9 }));
  assert.equal(lowEnergy(days)?.flag, true);
  assert.equal(lowEnergy(days.map((d) => ({ ...d, hrvLow: false })))?.flag, false);
  assert.equal(lowEnergy(days.map((d) => ({ ...d, weightKg: null }))), null);
});

test("restaurants: over budget left out, in budget and open first, then nearest", () => {
  assert.equal(fitsBudget("PRICE_LEVEL_INEXPENSIVE", 15), "yes");
  assert.equal(fitsBudget("PRICE_LEVEL_MODERATE", 15), "maybe");
  assert.equal(fitsBudget("PRICE_LEVEL_EXPENSIVE", 15), "no");
  assert.equal(fitsBudget(null, 15), "maybe");
  const p = (id: string, level: Place["priceLevel"], open: boolean | null, m: number): Place => ({ id, name: id, address: null, lat: null, lon: null, priceLevel: level, openNow: open, delivery: null, mapsUrl: null, distanceM: m });
  const r = rankPlaces([p("far", "PRICE_LEVEL_INEXPENSIVE", true, 900), p("dear", "PRICE_LEVEL_EXPENSIVE", true, 50), p("near", "PRICE_LEVEL_INEXPENSIVE", true, 200), p("closed", "PRICE_LEVEL_INEXPENSIVE", false, 10), p("unknown", null, true, 5)], 15);
  assert.deepEqual(r.map((x) => x.id), ["near", "far", "closed", "unknown"]);
  assert.ok(Math.abs(distanceM({ lat: 50.8467, lon: 4.3525 }, { lat: 50.8503, lon: 4.3517 }) - 404) < 10);
  assert.equal(cacheKey(50.84671, 4.35249, " Poke Bowl", "2026-12-21"), "50.847,4.352|poke bowl|2026-12-21");
});
