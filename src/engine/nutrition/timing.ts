// Sprint 18: when to eat what, around the day's sessions and work hours.
import { duringCarbs, type DaySession, type DayKind, type Targets } from "./targets.ts";

export type Slot = "breakfast" | "pre" | "during" | "after" | "lunch" | "snack" | "dinner" | "bed";
export type TimingItem = { atMin: number; slot: Slot; title: string; detail: string };

export const SLOT_LABEL: Record<Slot, string> = {
  breakfast: "Breakfast",
  pre: "Before",
  during: "During",
  after: "After",
  lunch: "Lunch",
  snack: "Snack",
  dinner: "Dinner",
  bed: "Before bed",
};

export type WorkDay = { startMin: number; endMin: number } | null;
export const DEFAULT_MEALS = { breakfast: 7 * 60, lunch: 12 * 60 + 30, dinner: 19 * 60 + 30 };

export const clock = (m: number) => `${String(Math.floor(((m % 1440) + 1440) % 1440 / 60)).padStart(2, "0")}:${String(((m % 60) + 60) % 60).padStart(2, "0")}`;
const r5 = (v: number) => Math.round(v / 5) * 5;

/** The day's eating schedule, sorted by time. Meals move out of a session's way. */
export function daySchedule(t: Targets, sessions: DaySession[], weightKg: number, tomorrow: DayKind): TimingItem[] {
  const out: TimingItem[] = [];
  const real = sessions.filter((s) => s.type !== "rest").sort((a, b) => a.startMin - b.startMin);
  const busy = (m: number) => real.some((s) => m > s.startMin - 90 && m < s.startMin + s.minutes + 20);
  const place = (want: number) => {
    for (let d = 0; d <= 180; d += 15) {
      if (!busy(want + d)) return want + d;
      if (!busy(want - d)) return want - d;
    }
    return want;
  };

  for (const s of real) {
    const hard = s.type === "threshold" || s.type === "hard" || s.type === "race" || s.type === "long" || s.minutes >= 75;
    if (s.startMin < 8 * 60 + 30) {
      out.push({ atMin: s.startMin - 30, slot: "pre", title: `Before ${s.title}`, detail: hard ? `30–40 g quick carbs (a banana and a slice of toast with honey) 30–60 min before; water.` : "Water. Running easy fasted is fine if it's under an hour; a banana if you're hungry." });
    } else {
      out.push({ atMin: s.startMin - 150, slot: "pre", title: `Before ${s.title}`, detail: `A carb-based meal 2–3 h before (${r5(weightKg * 1)}–${r5(weightKg * 2)} g carbs), low in fat and fibre; or a 30 g carb snack 30–60 min before.` });
    }
    const dc = duringCarbs(s.minutes);
    if (dc) out.push({ atMin: s.startMin + 45, slot: "during", title: `During ${s.title}`, detail: `${dc.perHour[0]}–${dc.perHour[1]} g carbs an hour from about 45 min (gels, drink or chews; ~${dc.total} g in all), and 400–800 ml fluid an hour.` });
    const next = real.find((x) => x.startMin > s.startMin);
    const soon = next && next.startMin - (s.startMin + s.minutes) < 8 * 60;
    if (hard || soon) {
      out.push({ atMin: s.startMin + s.minutes + 30, slot: "after", title: `After ${s.title}`, detail: `Within an hour: ${r5(weightKg * (soon ? 1.2 : 1))} g carbs and ${r5(weightKg * 0.3)} g protein${soon ? ", since the next session is within 8 h" : ""} (e.g. a recovery shake and a bagel, or yoghurt, granola and fruit).` });
    }
  }

  const per = t.protein.perMeal;
  out.push({ atMin: place(DEFAULT_MEALS.breakfast), slot: "breakfast", title: "Breakfast", detail: `${per} g protein and ${t.kind === "hard" ? "a big" : "a"} carb base (oats, bread, fruit).` });
  out.push({ atMin: place(DEFAULT_MEALS.lunch), slot: "lunch", title: "Lunch", detail: `${per} g protein, carbs to match the day; options below.` });
  out.push({ atMin: place(16 * 60), slot: "snack", title: "Snack", detail: real.some((s) => s.startMin >= 16 * 60) ? "Carbs before the evening session: fruit, a bar or a sandwich." : `${r5(per * 0.6)} g protein (skyr, nuts and fruit).` });
  const dinnerDetail =
    tomorrow === "hard"
      ? `Carb-rich for tomorrow's long or hard session (rice, pasta, potatoes), ${per} g protein, go easy on fat and fibre.`
      : t.kind === "rest"
        ? `${per} g protein, plenty of vegetables, a smaller carb portion.`
        : `${per} g protein, carbs to refill, vegetables.`;
  out.push({ atMin: place(DEFAULT_MEALS.dinner), slot: "dinner", title: "Dinner", detail: dinnerDetail });
  if (t.kind === "hard" || tomorrow === "hard") out.push({ atMin: 22 * 60, slot: "bed", title: "Before bed", detail: `About ${r5(weightKg * 0.4)} g slow protein (skyr, cottage cheese, milk) helps overnight recovery.` });

  return merge(out).sort((a, b) => a.atMin - b.atMin);
}

/** A meal within 90 min after a session is the recovery meal; a snack within an hour of a "before" item is that snack. */
function merge(items: TimingItem[]): TimingItem[] {
  let out = [...items];
  for (const after of items.filter((x) => x.slot === "after")) {
    const meal = out.find((x) => (x.slot === "dinner" || x.slot === "lunch") && x.atMin >= after.atMin - 30 && x.atMin <= after.atMin + 90);
    if (meal) {
      out = out.filter((x) => x !== after);
      meal.atMin = Math.min(meal.atMin, after.atMin);
      meal.detail = `${meal.detail} It's also your recovery meal: ${after.detail.replace(/^Within an hour: /, "").replace(/ \(e\.g\..*\)\.?$/, "")}.`;
    }
  }
  for (const pre of items.filter((x) => x.slot === "pre")) {
    const snack = out.find((x) => x.slot === "snack" && Math.abs(x.atMin - pre.atMin) <= 60);
    if (snack) out = out.filter((x) => x !== snack);
  }
  return out;
}
