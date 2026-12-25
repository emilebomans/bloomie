// One short text from the first model that can give it: Claude inside its
// budget, then the free ones. Used for summaries, the brief and the debrief.
import type { ChatMsg } from "../../engine/coach/claude.ts";
import { claudeBlocked, count, type Gate } from "../coach/budget.ts";
import type { Provider } from "../coach/run.ts";
import { callClaude, ClaudeError } from "./claude.ts";

export type Asked<T> = { ok: true; value: T; model: string; label: string } | { ok: false; reason: string };

/** `read` turns the JSON object into a value, or null when it isn't usable and the next model should try. */
export async function askJson<T>(x: { system: string; user: string; list: Provider[]; gate?: Gate; read: (j: Record<string, unknown>) => T | null; timeoutMs?: number }): Promise<Asked<T>> {
  if (!x.list.length) return { ok: false, reason: "No model key set" };
  const messages: ChatMsg[] = [{ role: "system", content: x.system }, { role: "user", content: x.user }];
  let last = "";
  for (const p of x.list) {
    try {
      let raw: string;
      if (p.key === "claude") {
        // Paid, so only where the spending can be counted.
        const why = x.gate ? claudeBlocked(x.gate) : "Claude skipped: nothing to count its cost against";
        if (why) {
          last = why;
          continue;
        }
        const { body, cost } = await callClaude({ apiKey: p.apiKey, model: p.model, messages, effort: "low", timeoutMs: x.timeoutMs ?? 30_000 });
        await count(x.gate!, "claude", (body.usage?.prompt_tokens ?? 0) + (body.usage?.completion_tokens ?? 0), cost);
        raw = body.choices[0].message.content ?? "";
      } else {
        const res = await fetch(p.url, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${p.apiKey}` },
          body: JSON.stringify({ model: p.model, messages, max_tokens: 500, response_format: { type: "json_object" }, ...(p.extra ?? {}) }),
          signal: AbortSignal.timeout(20_000),
        });
        if (!res.ok) {
          last = `${p.label} ${res.status}`;
          continue;
        }
        raw = ((await res.json()) as { choices?: { message?: { content?: string | null } }[] }).choices?.[0]?.message?.content ?? "";
      }
      const j = objectIn(raw);
      const value = j && x.read(j);
      if (value) return { ok: true, value, model: p.model, label: p.label };
      last = `${p.label}: answer wasn't usable`;
    } catch (e) {
      if (x.gate && e instanceof ClaudeError && e.cost) await count(x.gate, "claude", 0, e.cost);
      last = `${p.label}: ${e instanceof Error ? e.message : String(e)}`;
    }
  }
  return { ok: false, reason: last || "No model answered" };
}

function objectIn(raw: string): Record<string, unknown> | null {
  const m = /\{[\s\S]*\}/.exec(raw);
  if (!m) return null;
  try {
    const j: unknown = JSON.parse(m[0]);
    return j && typeof j === "object" && !Array.isArray(j) ? (j as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
