// Activity titles and summaries written from the fact sheet alone, by
// Claude's cheapest model when a key is set, else by the free models. Every number in the
// answer must be one of the facts; otherwise the template summary stays and the
// rejected answer is kept for tuning. One short call per activity.
import type { SupabaseClient } from "@supabase/supabase-js";
import { providers, type Provider } from "./coach/run.ts";
import { openGate, type Gate } from "./coach/budget.ts";
import { askJson } from "./ai/ask.ts";
import { todayIso } from "../engine/metrics/dates.ts";
import { TIME_ZONE } from "./env.ts";
import { pageAll } from "./thresholds.ts";
import { inventedNumbers, type FactSheet, type Summary } from "../engine/analysis/facts.ts";
import { prepareActivity, summaryFor } from "./data/analysis.ts";

const PROMPT = `You write the title, summary and note for one training session in Bloomie, a training app for one runner (Norwegian-style: easy running under LT1, controlled threshold just under LT2, strength).

Rules:
- Use only the facts given. Every number you write must appear in the facts (you may round). Never invent paces, distances, heart rates or comparisons.
- Title: at most 6 words, like "8 × 2 min at 4:05/km" or "Easy 40 min, 7.1 km" or "Strength: squats and pull-ups".
- Summary: exactly two plain sentences: what the session was, then how it went.
- Note: one short sentence worth remembering (a fade, drift, a missed target, a good sign), or "" if nothing stands out.
- Plain English, second person ("you"), no hype, no emojis, no markdown.

Answer with JSON only: {"title": "...", "summary": "...", "note": "..."}`;

export type Written = { ok: true; summary: Summary; model: string } | { ok: false; reason: string; rejected?: unknown };

export async function writeWithModel(sheet: FactSheet, list: Provider[] = providers(process.env, "fast"), gate?: Gate): Promise<Written> {
  const r = await askJson({ system: PROMPT, user: `Facts:\n${sheet.text}`, list, gate, read: readSummary });
  if (!r.ok) return r;
  const bad = inventedNumbers(`${r.value.title} ${r.value.summary} ${r.value.note}`, sheet.text);
  if (bad.length) return { ok: false, reason: `${r.label} used numbers not in the facts: ${bad.join(", ")}`, rejected: r.value };
  return { ok: true, summary: r.value, model: r.model };
}

function readSummary(j: Record<string, unknown>): Summary | null {
  const s = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const out = { title: s(j.title, 80), summary: s(j.summary, 400), note: s(j.note, 200) };
  return out.title && out.summary ? out : null;
}

/** Writes (or rewrites) one activity's summary with a model, if its facts changed since the last model summary. */
export async function refreshSummary(db: SupabaseClient, activityId: number, list: Provider[] = providers(process.env, "fast"), userId?: string): Promise<{ written: boolean; reason?: string }> {
  const p = await prepareActivity(db, activityId, userId);
  if (!p) return { written: false, reason: "Activity not found" };
  await summaryFor(db, activityId, p.input, p.sheet, userId); // the template stays if the model fails
  const { data } = await db.from("activity_summaries").select("model, fact_hash, rejected").eq("activity_id", activityId).maybeSingle();
  const cur = data as { model: string; fact_hash: string; rejected: { hash?: string } | null } | null;
  if (cur && cur.model !== "template" && cur.fact_hash === p.sheet.hash) return { written: false, reason: "Up to date" };
  // A model already failed the number check on these exact facts: don't ask again on every view.
  if (cur?.rejected?.hash === p.sheet.hash) return { written: false, reason: "Rejected before" };
  const w = await writeWithModel(p.sheet, list, await openGate(db, todayIso(TIME_ZONE), userId));
  if (!w.ok) {
    if (w.rejected) await db.from("activity_summaries").update({ rejected: { reason: w.reason, answer: w.rejected, hash: p.sheet.hash, at: new Date().toISOString() } }).eq("activity_id", activityId);
    return { written: false, reason: w.reason };
  }
  const { error } = await db.from("activity_summaries").upsert({ ...(userId ? { user_id: userId } : {}), activity_id: activityId, ...w.summary, model: w.model, fact_hash: p.sheet.hash, rejected: null, created_at: new Date().toISOString() }, { onConflict: "activity_id" });
  return error ? { written: false, reason: error.message } : { written: true };
}

/** Activities without a model-written summary, newest first. One whose answer failed the number check is left out until its facts change. */
export async function missingSummaries(db: SupabaseClient, limit: number): Promise<number[]> {
  const [acts, sums] = await Promise.all([
    pageAll(db, "activities", "id, start_time", (q) => q.order("start_time", { ascending: false }).order("id")) as Promise<{ id: number }[]>,
    pageAll(db, "activity_summaries", "activity_id, model, rejected", (q) => q.order("activity_id")) as Promise<{ activity_id: number; model: string; rejected: unknown }[]>,
  ]);
  const done = new Set(sums.filter((s) => s.model !== "template" || s.rejected).map((s) => s.activity_id));
  return acts.map((a) => a.id).filter((id) => !done.has(id)).slice(0, limit);
}
