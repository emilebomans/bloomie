// Sprint 23: the morning brief. Facts from the engine, words from a model,
// every number checked. Null when no model answers or one makes a number up.
import type { SupabaseClient } from "@supabase/supabase-js";
import { inventedNumbers } from "../../engine/analysis/facts.ts";
import { briefFacts } from "../../engine/coach/brief.ts";
import { addDays } from "../../engine/metrics/dates.ts";
import { sportLabel } from "../../engine/shared/sports.ts";
import { askJson } from "../ai/ask.ts";
import { openGate } from "../coach/budget.ts";
import { providers } from "../coach/run.ts";
import { TIME_ZONE } from "../env.ts";
import { heatFor } from "../weather.ts";
import { nutritionDay } from "./nutrition-day.ts";
import { getAthleteState } from "./state.ts";

export const BRIEF_PROMPT = `You write the morning brief in Bloomie, a training app for one athlete who trains Norwegian-style and has a demanding job. He reads it in ten seconds on his phone.

Rules:
- 2 to 4 short sentences, at most 70 words in all.
- In this order: today's session and why it fits (or doesn't) with how he recovered; what stands out from last night or yesterday; one thing to watch or do.
- Use only the facts given. Every number must appear in them. Leave out numbers that don't help. Never invent a session, a pace or a cause.
- If nothing is planned, say so and say what his recovery allows in general terms (rest, easy, or anything). Don't prescribe a workout.
- Never suggest more or harder than planned. If readiness is amber or red, say to take it easier.
- If there is "New today", work it in; it matters most.
- Plain English, second person, no greeting, no hype, no emojis, no markdown.

Answer with JSON only: {"brief": "..."}`;

export async function writeBrief(db: SupabaseClient, today: string, news: string | null, userId?: string): Promise<string | null> {
  const list = providers(process.env, "fast");
  if (!list.length) return null;
  const [state, acts, heat, fuel, gate] = await Promise.all([
    getAthleteState(db, today),
    db.from("activities").select("name, sport, duration_s, tss").eq("local_date", addDays(today, -1)).gte("duration_s", 300),
    heatFor(db, today, today, TIME_ZONE).catch(() => null),
    nutritionDay(db, today, today, TIME_ZONE).catch(() => null),
    openGate(db, today, userId),
  ]);
  const facts = briefFacts({
    state,
    weekday: new Date(`${today}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" }),
    yesterday: ((acts.data ?? []) as { name: string | null; sport: string; duration_s: number; tss: number | null }[]).map((a) => ({ name: sportLabel(a.sport), minutes: Math.round(Number(a.duration_s) / 60), tss: a.tss === null ? null : Number(a.tss) })),
    heatNote: heat?.note ?? null,
    // With an assumed weight the grams would be a guess.
    fuel: fuel && !fuel.weight.assumed ? { kind: fuel.targets.kind, carbsG: fuel.targets.carbs.g, proteinG: fuel.targets.protein.g } : null,
    news,
  });
  const r = await askJson({
    system: BRIEF_PROMPT,
    user: `Facts:\n${facts}`,
    list,
    gate,
    // A made-up number counts as no answer, so the next model gets a try.
    read: (j) => {
      const t = typeof j.brief === "string" ? j.brief.trim() : "";
      return t && t.length <= 700 && !inventedNumbers(t, facts).length ? t : null;
    },
  });
  if (!r.ok) throw new Error(r.reason);
  return r.value;
}
