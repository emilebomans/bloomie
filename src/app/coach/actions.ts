"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server.ts";
import { emitEvent } from "@/lib/data/events.ts";
import { todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { latestZones } from "@/lib/data/zones.ts";
import { planZones } from "@/lib/data/plan.ts";
import { coachTurn, CoachUnavailable, type Msg } from "@/lib/coach/run.ts";
import { checkChange } from "@/engine/guard/guard.ts";
import { applyChange, guardState } from "@/lib/coach/state.ts";
import type { Proposal } from "@/lib/coach/tools.ts";

const HISTORY = 16;

export async function sendMessage(f: FormData) {
  const text = String(f.get("message") ?? "").trim().slice(0, 4000);
  if (!text) redirect("/coach");
  const db = await createClient();
  const today = todayIso(TIME_ZONE);
  const { data: past } = await db.from("chat_messages").select("role, content").order("created_at", { ascending: false }).limit(HISTORY);
  const history: Msg[] = ((past ?? []) as { role: "user" | "assistant"; content: string }[]).reverse().map((m) => ({ role: m.role, content: m.content }));
  // The API needs the history to start with the athlete.
  while (history.length && history[0].role !== "user") history.shift();

  await db.from("chat_messages").insert({ role: "user", content: text });
  try {
    const reply = await coachTurn(db, today, history, text);
    const { error } = await db.from("chat_messages").insert({
      role: "assistant",
      content: reply.text,
      proposed_change: reply.proposals.length ? { proposals: reply.proposals } : null,
      tool_calls: reply.toolLog,
      usage: reply.usage,
    });
    if (error) throw new Error(error.message);
    await emitEvent(db, { type: "coach.replied", source: "coach", entity: "chat", payload: { proposals: reply.proposals.length, tools: reply.toolLog.length } });
  } catch (e) {
    const msg = e instanceof CoachUnavailable ? "The coach isn't connected yet: add GEMINI_API_KEY (and GROQ_API_KEY as a fallback) in Vercel, Settings → Environment Variables, then redeploy." : `Something went wrong: ${e instanceof Error ? e.message : String(e)}`;
    await db.from("chat_messages").insert({ role: "assistant", content: msg, tool_calls: [] });
  }
  revalidatePath("/coach");
  redirect("/coach#latest");
}

/** Accept or decline one proposal. Accepting checks it again against today's data first. */
export async function decide(f: FormData) {
  const id = Number(f.get("message_id"));
  const index = Number(f.get("index"));
  const decision = String(f.get("decision"));
  if (!Number.isInteger(id) || !Number.isInteger(index) || !["accept", "decline"].includes(decision)) throw new Error("Bad request");
  const db = await createClient();
  const { data } = await db.from("chat_messages").select("proposed_change").eq("id", id).maybeSingle();
  const proposals = ((data?.proposed_change as { proposals?: Proposal[] } | null)?.proposals ?? []).slice();
  const p = proposals[index];
  if (!p || p.status !== "pending") redirect("/coach");
  if (decision === "decline") {
    proposals[index] = { ...p, status: "declined" };
  } else {
    const today = todayIso(TIME_ZONE);
    const check = checkChange(p.change, await guardState(db, today));
    if (!check.ok) {
      proposals[index] = { ...p, status: "blocked", note: check.problems.join(" ") };
    } else {
      await applyChange(db, p.change, planZones(await latestZones(db)), `Coach: ${p.change.reason}`);
      proposals[index] = { ...p, status: "accepted", note: `Saved on ${today}.` };
    }
  }
  await db.from("chat_messages").update({ proposed_change: { proposals } }).eq("id", id);
  const q = proposals[index];
  await emitEvent(db, { type: `coach.proposal.${q.status}`, source: "you", entity: "chat_message", entityId: id, payload: { index, kind: p.change.kind, reason: p.change.reason, note: q.note ?? null } });
  revalidatePath("/coach");
  revalidatePath("/");
  revalidatePath("/calendar");
  redirect(`/coach#m${id}`);
}

export async function clearChat() {
  const db = await createClient();
  const { data } = await db.auth.getUser();
  if (data.user) await db.from("chat_messages").delete().eq("user_id", data.user.id);
  revalidatePath("/coach");
  redirect("/coach");
}
