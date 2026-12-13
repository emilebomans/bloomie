"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server.ts";
import { emitEvent } from "@/lib/data/events.ts";
import { todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { latestZones } from "@/lib/data/zones.ts";
import { planZones } from "@/lib/data/plan.ts";
import { coachTurn, CoachOutOfBudget, CoachUnavailable, type Msg } from "@/lib/coach/run.ts";
import { checkChange } from "@/engine/guard/guard.ts";
import { applyChange, guardState } from "@/lib/coach/state.ts";
import { isFact, isWeek, type ChangeProposal, type Proposal } from "@/lib/coach/tools.ts";
import { addBlockAndCompile } from "@/lib/data/compiler.ts";
import { confirmFact } from "@/lib/data/memory.ts";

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
    const msg = e instanceof CoachOutOfBudget ? e.message : e instanceof CoachUnavailable ? "The coach isn't connected yet: add GEMINI_API_KEY (and GROQ_API_KEY as a fallback) in Vercel, Settings → Environment Variables, then redeploy." : `Something went wrong: ${e instanceof Error ? e.message : String(e)}`;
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
  const today = todayIso(TIME_ZONE);
  if (decision === "decline") {
    proposals[index] = { ...p, status: "declined" };
  } else if (isWeek(p)) {
    const r = await addBlockAndCompile(db, p.block, "coach", today);
    proposals[index] = { ...p, status: "accepted", lines: r.lines, problems: r.problems, note: `Saved on ${today}: ${r.edits.length} change${r.edits.length === 1 ? "" : "s"}, each checked by the rules. Removing the block in the Calendar undoes them.` };
  } else if (isFact(p)) {
    const n = await confirmFact(db, p.fact, "coach", today);
    proposals[index] = { ...p, status: "accepted", note: n ? `Remembered.${p.fact.data?.avoid ? ` ${n.moved} upcoming session${n.moved === 1 ? "" : "s"} moved.` : ""} See Settings → What Bloomie knows.` : "Remembered." };
  } else {
    const cp = p as ChangeProposal;
    const check = checkChange(cp.change, await guardState(db, today));
    if (!check.ok) {
      proposals[index] = { ...cp, status: "blocked", note: check.problems.join(" ") };
    } else {
      await applyChange(db, cp.change, planZones(await latestZones(db)), `Coach: ${cp.change.reason}`);
      proposals[index] = { ...cp, status: "accepted", note: `Saved on ${today}.` };
    }
  }
  await db.from("chat_messages").update({ proposed_change: { proposals } }).eq("id", id);
  const q = proposals[index];
  await emitEvent(db, { type: `coach.proposal.${q.status}`, source: "you", entity: "chat_message", entityId: id, payload: { index, kind: isWeek(p) ? "week" : isFact(p) ? "fact" : (p as ChangeProposal).change.kind, reason: isWeek(p) || isFact(p) ? p.reason : (p as ChangeProposal).change.reason, note: q.note ?? null } });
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
