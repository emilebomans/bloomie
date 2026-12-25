// Coach: a Claude chat that reads your data, plan and insights, explains, and
// proposes plan changes that you accept or decline.
import Link from "next/link";
import { createClient } from "@/lib/supabase/server.ts";
import { isFact, isWeek, type Proposal } from "@/lib/coach/tools.ts";
import { clearChat, decide, sendMessage } from "./actions.ts";
import { providers } from "@/lib/coach/run.ts";

export const dynamic = "force-dynamic";
export const maxDuration = 300; // several model calls with tools in one reply

type Row = { id: number; created_at: string; role: "user" | "assistant"; content: string; proposed_change: { proposals?: Proposal[] } | null; tool_calls: { tool: string; input: unknown }[]; usage: { provider?: string; model?: string; fallbacks?: string[]; costUsd?: number } | null };

const SUGGESTIONS = [
  "I'm in London Monday to Wednesday next week, no gym and no time to run. Rebuild the week.",
  "How should I train this week, given how I've slept and recovered?",
  "Why did the morning rules change today's session?",
  "What's the one gap I should fix first, and why?",
  "Can I move my threshold session to Saturday?",
  "Am I on track for my race?",
];

const TOOL_LABEL: Record<string, string> = {
  get_overview: "today's overview",
  get_plan: "the plan",
  get_activities: "activities",
  get_health: "health data",
  get_insights: "Insights",
  get_predictions: "forecasts",
  get_library: "the workout library",
  get_easy_run_audit: "the easy-run audit",
  get_nutrition: "nutrition",
  propose_change: "the safety rules",
};

/** Paragraphs and "- " lists; nothing else is rendered as markup. */
function Prose({ text }: { text: string }) {
  return (
    <>
      {text.split(/\n{2,}/).map((para, i) => {
        const lines = para.split("\n");
        if (lines.every((l) => /^\s*[-•*] /.test(l))) return <ul key={i}>{lines.map((l, j) => <li key={j}>{l.replace(/^\s*[-•*] /, "").replace(/\*\*/g, "")}</li>)}</ul>;
        return <p key={i}>{para.replace(/\*\*/g, "")}</p>;
      })}
    </>
  );
}

export default async function CoachPage() {
  const db = await createClient();
  const { data } = await db.from("chat_messages").select("id, created_at, role, content, proposed_change, tool_calls, usage").order("created_at", { ascending: false }).limit(60);
  const rows = ((data ?? []) as Row[]).reverse();
  const list = providers();
  const connected = list.length > 0;

  return (
    <main className="narrow">
      <div className="page-head">
        <div>
          <h1>Coach</h1>
          <p className="muted sub">Ask about your training. The coach reads your data, plan and insights; any change it suggests waits for you to accept it, and the safety rules have to allow it. <Link href="/coach/record">Track record</Link> · <Link href="/settings/memory">What it knows about you</Link></p>
        </div>
        {rows.length ? (
          <form action={clearChat}>
            <button type="submit" className="quiet small-btn">Clear chat</button>
          </form>
        ) : null}
      </div>
      {!connected ? (
        <p className="notice warn" role="status">
          Not connected yet. Add a Claude key, or a free Gemini one: <Link href="/settings/connections">Settings → Connections</Link> shows how.
        </p>
      ) : null}

      <div className="chat" aria-live="polite">
        {rows.map((m, i) => (
          <article key={m.id} id={`m${m.id}`} className={`msg ${m.role}`}>
            {i === rows.length - 1 ? <span id="latest" /> : null}
            <div className="who">{m.role === "user" ? "You" : "Coach"}</div>
            <div className="body"><Prose text={m.content} /></div>
            {m.role === "assistant" && m.tool_calls?.length ? (
              <details className="small muted">
                <summary>
                  Looked at {[...new Set(m.tool_calls.map((t) => TOOL_LABEL[t.tool] ?? t.tool))].join(", ")}
                  {m.usage?.provider ? ` · ${m.usage.provider} (${m.usage.model})${m.usage.fallbacks?.length ? ", after a fallback" : ""}${m.usage.costUsd ? `, $${m.usage.costUsd.toFixed(3)}` : ""}` : ""}
                </summary>
                <ul className="plain">{m.tool_calls.map((t, j) => <li key={j}><code>{t.tool}</code> {JSON.stringify(t.input)}</li>)}</ul>
              </details>
            ) : null}
            {(m.proposed_change?.proposals ?? []).map((p, j) => (
              <div key={j} className={`proposal ${p.status}`}>
                {isWeek(p) ? (
                  <>
                    <div><strong>{p.block.kind === "travel" ? "Travel" : p.block.kind === "illness" ? "Ill" : "Heavy work week"}{p.block.note ? ` (${p.block.note})` : ""}, {p.block.start} to {p.block.end}: {p.lines.length ? `${p.lines.length} change${p.lines.length === 1 ? "" : "s"}` : "nothing needs to change"}</strong></div>
                    <p className="small" style={{ margin: "2px 0 4px" }}>{p.reason}</p>
                    {p.lines.length ? <ul className="small" style={{ margin: "0 0 6px", paddingLeft: 18 }}>{p.lines.map((l) => <li key={l}>{l}</li>)}</ul> : null}
                    {p.problems.length ? <p className="small muted" style={{ margin: "0 0 6px" }}>{p.problems.join(" ")}</p> : null}
                  </>
                ) : isFact(p) ? (
                  <>
                    <div><strong>Remember this? {p.fact.text}</strong></div>
                    <p className="small" style={{ margin: "2px 0 6px" }}>{p.reason}{p.fact.data?.avoid ? " Once confirmed, the plan keeps that time free." : ""}</p>
                  </>
                ) : (
                  <>
                    <div><strong>{p.check.summary}</strong></div>
                    <p className="small" style={{ margin: "2px 0 6px" }}>{p.change.reason}</p>
                  </>
                )}
                {p.status === "pending" ? (
                  <form action={decide} className="row" style={{ gap: 6 }}>
                    <input type="hidden" name="message_id" value={m.id} />
                    <input type="hidden" name="index" value={j} />
                    <button type="submit" name="decision" value="accept" className="small-btn">{isFact(p) ? "Remember" : "Accept"}</button>
                    <button type="submit" name="decision" value="decline" className="quiet small-btn">Decline</button>
                  </form>
                ) : (
                  <p className="small muted" style={{ margin: 0 }}>
                    {p.status === "accepted" ? "Accepted." : p.status === "declined" ? "Declined." : "Not saved: the safety rules no longer allow it."} {p.note ?? ""}
                    {p.status === "accepted" ? <> <Link href="/">Today</Link> · <Link href="/calendar">Calendar</Link></> : null}
                  </p>
                )}
              </div>
            ))}
          </article>
        ))}
      </div>

      {!rows.length ? (
        <div className="chips" style={{ margin: "12px 0" }}>
          {SUGGESTIONS.map((s) => (
            <form action={sendMessage} key={s}>
              <input type="hidden" name="message" value={s} />
              <button type="submit" className="quiet small-btn">{s}</button>
            </form>
          ))}
        </div>
      ) : null}

      <form action={sendMessage} className="composer">
        <label htmlFor="msg" className="sr-only">Message</label>
        <textarea id="msg" name="message" rows={3} placeholder="Ask the coach…" required disabled={!connected} />
        <div className="row" style={{ justifyContent: "space-between" }}>
          <span className="small muted">
            {connected ? `${list.map((p) => p.label).join(", then ")}. ` : ""}Replies take 10 to 30 seconds while it reads your data. Not medical advice.
            {list.some((p) => p.key === "gemini") ? " When Gemini's free tier answers, Google may use what's sent to improve its products." : ""}
          </span>
          <button type="submit" disabled={!connected}>Send</button>
        </div>
      </form>
    </main>
  );
}
