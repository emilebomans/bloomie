// What the coach knows before it calls a tool: today's snapshot, levels, blocks
// and the facts you've confirmed, in about 1,500 tokens.
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "../../engine/metrics/dates.ts";
import { getAthleteState } from "../data/state.ts";
import { loadLevels, loadBlocks } from "../data/compiler.ts";
import { loadFacts } from "../data/memory.ts";
import { factsForPrompt } from "../../engine/coach/memory.ts";
import { PROG_ZONES, ZONE_LABEL } from "../../engine/plan/levels.ts";

export const CONTEXT_CHARS = 6000;

const pace = (s: number | null) => (s ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}/km` : "not set");

export async function coachContext(db: SupabaseClient, today: string): Promise<string> {
  const [st, levels, blocks, facts] = await Promise.all([
    getAthleteState(db, today).catch(() => null),
    loadLevels(db, today).catch(() => null),
    loadBlocks(db, today, addDays(today, 42)).catch(() => []),
    loadFacts(db).catch(() => []),
  ]);
  const L: string[] = [];
  if (st) {
    L.push(`Readiness ${st.score.score}/100 (${st.score.color})${st.score.parts.length ? `: ${st.score.parts.slice(0, 3).map((p) => `${p.detail} (${p.points})`).join("; ")}` : ""}.`);
    if (st.load) L.push(`Fitness (CTL) ${Math.round(st.load.ctl)}, fatigue (ATL) ${Math.round(st.load.atl)}, form (TSB) ${Math.round(st.load.tsb)}.`);
    const ses = (xs: typeof st.plan.today) => (xs.length ? xs.map((s) => `${s.title} [id ${s.id}, ${s.status}${s.seconds ? `, ${Math.round(s.seconds / 60)} min` : ""}]`).join("; ") : "nothing");
    L.push(`Today: ${ses(st.plan.today)}. Tomorrow: ${ses(st.plan.tomorrow)}.`);
    if (st.zones) L.push(`Zones: LTHR ${st.zones.lthr ?? "?"}, LT1 HR ${st.zones.lt1Hr ?? "?"}, threshold pace ${pace(st.zones.thresholdPaceSPerKm)}.`);
    if (st.threshold?.lt2Mps) L.push(`Rolling estimate (${st.threshold.date}, ${st.threshold.quality}): LTHR ${st.threshold.lthr ?? "?"}, LT2 pace ${pace(1000 / st.threshold.lt2Mps)}.`);
    L.push(st.nextRace ? `Next race: ${st.nextRace.name} on ${st.nextRace.date} (${st.nextRace.priority}, ${st.nextRace.daysTo} days).` : "No race entered.");
    if (st.insights.top.length) L.push(`Top Insights gaps: ${st.insights.top.slice(0, 3).map((i) => i.title).join("; ")}.`);
  }
  if (levels) L.push(`Levels (1–10): ${PROG_ZONES.map((z) => `${ZONE_LABEL[z]} ${levels[z].level.toFixed(1)}`).join(", ")}.`);
  if (blocks.length) L.push(`Blocks ahead: ${blocks.map((b) => `${b.kind} ${b.start}–${b.end}${b.missing.length ? ` (no ${b.missing.join(", ")})` : ""}`).join("; ")}.`);
  const pending = facts.filter((f) => !f.confirmed).length;
  const text = `Snapshot for ${today}:\n${L.join("\n")}\n\nWhat the athlete has confirmed about themselves:\n${factsForPrompt(facts, 1500)}${pending ? `\n(${pending} more waiting for the athlete to confirm; don't rely on them.)` : ""}`;
  return text.length > CONTEXT_CHARS ? `${text.slice(0, CONTEXT_CHARS - 20)}…(cut)` : text;
}
