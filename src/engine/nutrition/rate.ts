// Sprint 18: good, okay or poor for today, with one line on why, and the
// options to show for lunch and dinner.
import { DISHES, type Avoid, type Dish, type Meal } from "./dishes.ts";
import type { DayKind, Targets } from "./targets.ts";

export type Rating = "good" | "okay" | "poor";
export type MealContext = {
  meal: Meal;
  kind: DayKind;
  tomorrow: DayKind;
  /** Minutes from the meal to the next session that day, null if none after it. */
  toNextSessionMin: number | null;
  targets: Pick<Targets, "carbs" | "protein">;
  budget: number;
  avoid: Avoid[];
};
export type Rated = { dish: Dish; rating: Rating; why: string; score: number };

/** Points: 2 good, 1 okay, 0 poor; the worst rule wins. */
export function rateDish(d: Dish, c: MealContext): Rated {
  const notes: { r: Rating; why: string }[] = [];
  // Body weight from the targets; a main meal of 1.2 g/kg carbs or more fuels a big day (the rest comes from breakfast, snacks and during).
  const kg = c.targets.carbs.g / c.targets.carbs.perKg;
  const carbShare = c.targets.carbs.g * 0.25;
  const sessionSoon = c.toNextSessionMin !== null && c.toNextSessionMin < 180;
  const fuel = c.kind === "hard" || (c.meal === "dinner" && c.tomorrow === "hard");

  if (sessionSoon && (d.heavy || d.fat >= 30)) notes.push({ r: "poor", why: `heavy and slow to digest with a session in ${Math.round((c.toNextSessionMin as number) / 60 * 2) / 2} h` });
  else if (sessionSoon && d.fibre) notes.push({ r: "okay", why: "a lot of fibre this close to a session" });

  if (fuel) {
    if (d.carbs >= 1.2 * kg && d.protein >= 25) notes.push({ r: "good", why: c.meal === "dinner" && c.tomorrow === "hard" ? "carbs to fill up for tomorrow, plus protein" : "carbs and protein for a big day" });
    else if (d.carbs < 0.85 * kg) notes.push({ r: "poor", why: `too few carbs for a ${c.targets.carbs.perKg} g/kg day` });
    else notes.push({ r: "okay", why: "a bit light on carbs for today" });
  } else if (c.kind === "rest") {
    if (d.protein >= 30 && d.carbs <= 90 && d.fat <= 25) notes.push({ r: "good", why: "protein for recovery without more carbs than a rest day needs" });
    else if (d.carbs >= 110 || d.fat >= 40) notes.push({ r: "poor", why: "a lot of energy for a rest day" });
    else notes.push({ r: "okay", why: "fine for a rest day" });
  } else {
    if (d.protein >= 25 && d.carbs >= 60 && d.fat <= 30) notes.push({ r: "good", why: "balanced carbs and protein for an easy or moderate day" });
    else notes.push({ r: "okay", why: d.fat > 30 ? "on the rich side" : "fine" });
  }
  if (d.protein < 20) notes.push({ r: "okay", why: `only ~${d.protein} g protein; add some (aim ${c.targets.protein.perMeal} g a meal)` });
  if (d.heavy && !sessionSoon && notes.every((n) => n.r !== "poor")) notes.push({ r: "okay", why: "rich: fine now and then" });

  const order: Rating[] = ["poor", "okay", "good"];
  const worst = notes.reduce((w, n) => (order.indexOf(n.r) < order.indexOf(w.r) ? n : w), notes[0]);
  const rating = worst.r;
  const base = rating === "good" ? 2 : rating === "okay" ? 1 : 0;
  // Closer to a third of the day's carbs and the protein target ranks higher.
  const fit = 1 - Math.min(1, Math.abs(d.carbs - carbShare) / carbShare) * 0.5 - Math.min(1, Math.max(0, c.targets.protein.perMeal - d.protein) / 30) * 0.5;
  return { dish: d, rating, why: worst.why[0].toUpperCase() + worst.why.slice(1), score: base + fit };
}

export type Learned = Map<string, number>;

/**
 * Up to 3 options for a meal within budget and your foods to avoid: the best
 * rated, from different cuisines, nudged by what you picked before (+0.3 a
 * time, up to +0.9), skipping dishes already offered for the other meal. Plus one popular poor
 * choice to steer clear of today, if there is one.
 */
export function mealOptions(c: MealContext, learned: Learned = new Map(), already: string[] = []): { options: Rated[]; avoid: Rated | null } {
  const allowed = DISHES.filter((d) => d.meals.includes(c.meal) && d.price <= c.budget && !(d.contains ?? []).some((x) => c.avoid.includes(x)));
  const rated = allowed.map((d) => {
    const r = rateDish(d, c);
    return { ...r, score: r.score + Math.min(0.9, learned.get(d.key) ?? 0) };
  });
  rated.sort((a, b) => b.score - a.score || a.dish.price - b.dish.price);
  const options: Rated[] = [];
  for (const r of rated) {
    if (options.length >= 3) break;
    if (r.rating === "poor") continue;
    if (options.some((o) => o.dish.cuisine === r.dish.cuisine)) continue;
    if (already.includes(r.dish.key)) continue;
    options.push(r);
  }
  // Too few without repeats (a tight budget or many foods left out): allow them back.
  for (const r of rated) {
    if (options.length >= 2) break;
    if (r.rating !== "poor" && !options.includes(r)) options.push(r);
  }
  const avoid = rated.filter((r) => r.rating === "poor").sort((a, b) => (b.dish.heavy ? 1 : 0) - (a.dish.heavy ? 1 : 0))[0] ?? null;
  return { options, avoid };
}

/** From meal logs: +0.3 each time a suggested dish was eaten (skipped meals carry no dish). */
export function learnFrom(logs: { dish_key: string | null; choice: string }[]): Learned {
  const m: Learned = new Map();
  for (const l of logs) {
    if (!l.dish_key) continue;
    const d = l.choice === "suggested" ? 0.3 : 0;
    m.set(l.dish_key, (m.get(l.dish_key) ?? 0) + d);
  }
  return m;
}
