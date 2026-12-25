// Settings → System: is Bloomie healthy, what ran, what's switched on.
import Link from "next/link";
import { createClient } from "@/lib/supabase/server.ts";
import { systemHealth, REQUIRED_KEYS } from "@/lib/health.ts";
import { FLAGS, getFlags, type FlagName } from "@/lib/data/settings.ts";
import { recentEvents } from "@/lib/data/events.ts";
import { backfillSummaries, saveTrainingPlace, toggleFlag } from "../actions.ts";
import { trainingPlace } from "@/lib/weather.ts";
import { McpToken } from "@/components/McpToken.tsx";
import { claudeSpend, limits } from "@/lib/coach/budget.ts";
import { todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { headers } from "next/headers";
import { SOURCE_LABEL, when } from "@/components/plan/PlanChanges.tsx";

export const dynamic = "force-dynamic";

export const maxDuration = 60;

export default async function SystemPage({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string; n?: string; why?: string }> }) {
  const { saved, error, n, why } = await searchParams;
  const db = await createClient();
  const [health, flags, events, place, sums, acts, usage, tokenRow, h, spend] = await Promise.all([
    systemHealth(db),
    getFlags(db),
    recentEvents(db, 25),
    trainingPlace(db),
    db.from("activity_summaries").select("activity_id", { count: "exact", head: true }).neq("model", "template"),
    db.from("activities").select("id", { count: "exact", head: true }),
    db.from("provider_usage").select("provider, requests, tokens").eq("day", todayIso(TIME_ZONE)),
    db.from("settings").select("updated_at").eq("key", "mcp.token_hash").maybeSingle(),
    headers(),
    claudeSpend(db, todayIso(TIME_ZONE)).catch(() => null),
  ]);
  const lim = limits();
  const used = new Map(((usage.data ?? []) as { provider: string; requests: number; tokens: number }[]).map((u) => [u.provider, u]));
  const mcpUrl = `https://${h.get("host") ?? "bloomie-emile-bomans-projects.vercel.app"}/api/mcp`;
  const required = new Set<string>(REQUIRED_KEYS);
  return (
    <main className="narrow">
      <div className="page-head">
        <div>
          <p className="small muted" style={{ marginBottom: 4 }}>
            <Link href="/settings">Settings</Link>
          </p>
          <h1>System</h1>
          <p className="muted sub small">Environment: {health.environment}</p>
        </div>
      </div>
      {saved === "summaries" ? <p className="notice">{n ?? 0} summaries written.{why ? ` Stopped: ${why}` : ""}</p> : saved ? <p className="notice">Saved.</p> : null}

      <section className={`panel${health.ok ? "" : " health-bad"}`} aria-label="Health">
        <h3>{health.ok ? "All good" : "Needs attention"}</h3>
        {health.problems.length ? (
          <ul className="small" style={{ margin: 0 }}>
            {health.problems.map((p) => <li key={p.kind}>{p.text}</li>)}
          </ul>
        ) : (
          <p className="small muted" style={{ margin: 0 }}>Every key is set and the last sync worked.</p>
        )}
      </section>

      <section className="panel" aria-label="Keys">
        <h3>Keys</h3>
        <p className="small muted">Whether each is set here. Values are never shown.</p>
        <table className="small">
          <tbody>
            {Object.entries(health.keys).map(([k, set]) => (
              <tr key={k}>
                <td><code>{k}</code></td>
                <td>{set ? "Set" : required.has(k) ? <strong className="warn">Missing</strong> : <span className="muted">Not set (optional)</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="panel" aria-label="Sync runs">
        <h3>Last {health.runs.length} syncs</h3>
        <table className="small">
          <thead><tr><th>Started</th><th>Result</th><th>Notes</th></tr></thead>
          <tbody>
            {health.runs.map((r) => (
              <tr key={r.started_at}>
                <td>{when(r.started_at)}</td>
                <td>{r.finished_at === null ? "Running or stopped" : r.ok ? "OK" : <strong className="warn">Failed</strong>}</td>
                <td className="muted">{r.summary?.error ? r.summary.error.slice(0, 160) : (r.summary?.warnings ?? []).slice(0, 2).join(" · ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="panel" aria-label="Feature flags">
        <h3>Feature flags</h3>
        {(Object.keys(FLAGS) as FlagName[]).map((name) => (
          <div key={name} className="change">
            <div className="change-text">
              <span>{FLAGS[name].label}</span>
              <span className="small muted"> · {flags[name] ? "on" : "off"}</span>
            </div>
            <form action={toggleFlag}>
              <input type="hidden" name="name" value={name} />
              <input type="hidden" name="on" value={flags[name] ? "false" : "true"} />
              <button type="submit" className="quiet small-btn">{flags[name] ? "Turn off" : "Turn on"}</button>
            </form>
          </div>
        ))}
      </section>

      <section className="panel" aria-label="Training place">
        <h3>Where and when you train</h3>
        <p className="small muted">For heat-adjusted pace targets: the forecast at this place and hour, from Open-Meteo.</p>
        {error === "place" ? <p className="notice warn">Check the coordinates and hour.</p> : null}
        <form action={saveTrainingPlace} className="row" style={{ gap: 8 }}>
          <label className="small">Place <input name="name" defaultValue={place.name} style={{ width: 110 }} /></label>
          <label className="small">Latitude <input name="lat" inputMode="decimal" defaultValue={place.lat} style={{ width: 80 }} /></label>
          <label className="small">Longitude <input name="lon" inputMode="decimal" defaultValue={place.lon} style={{ width: 80 }} /></label>
          <label className="small">Usual hour <input name="hour" type="number" min={0} max={23} defaultValue={place.hour} style={{ width: 56 }} /></label>
          <button type="submit" className="small-btn">Save</button>
        </form>
      </section>

      <section className="panel" aria-label="Activity summaries">
        <h3>Activity summaries</h3>
        <p className="small muted">
          {sums.count ?? 0} of {acts.count ?? 0} activities have a summary written by a model; the rest show a template one until opened. New activities get one at the next sync, and up to 40 older ones every night. Every number a model writes is checked against the activity&apos;s facts.
        </p>
        <form action={backfillSummaries}>
          <button type="submit" className="small-btn">Write the next 12, newest first</button>
        </form>
      </section>

      <section className="panel" aria-label="Models today">
        <h3>Models today</h3>
        <p className="small muted">{spend ? <>Claude has cost <strong>${spend.spent.toFixed(2)}</strong> of ${spend.cap.toFixed(2)} this month (CLAUDE_MONTHLY_BUDGET_USD changes the cap). </> : <>Claude&apos;s spending can&apos;t be read, so it is paused. </>}Past the cap the free models take over, each with its own daily budget. <Link href="/settings/connections">Connections</Link></p>
        <table className="small">
          <tbody>
            {(["claude", "gemini", "cloudflare", "groq"] as const).map((p) => (
              <tr key={p}>
                <td>{p === "claude" ? "Claude" : p === "gemini" ? "Gemini" : p === "cloudflare" ? "Cloudflare Workers AI" : "Groq"}</td>
                <td>{used.get(p)?.requests ?? 0} of {lim[p]} requests</td>
                <td className="muted">{used.get(p) ? `${Math.round(Number(used.get(p)!.tokens) / 1000)}k tokens` : ""}{p === "cloudflare" && !health.keys.CLOUDFLARE_AI_TOKEN ? "not set up (optional)" : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="panel" aria-label="MCP">
        <h3>Read your data from Claude or ChatGPT (MCP)</h3>
        <p className="small muted">A read-only server at <code>{mcpUrl}</code> with four tools: get_state, get_activities, get_plan and get_insights. {tokenRow.data ? `Token made ${String((tokenRow.data as { updated_at: string }).updated_at).slice(0, 10)}.` : "No token yet."}</p>
        <McpToken url={mcpUrl} hasToken={!!tokenRow.data} />
      </section>

      <section className="panel" aria-label="Export">
        <h3>Your data</h3>
        <p className="small muted" style={{ marginTop: 0 }}>Every table as JSON, the main ones also as CSV, in one zip. It is stored privately and opens through a link that expires after an hour; the last three exports are kept. Original .FIT files stay in storage.</p>
        <a className="button small-btn" href="/api/export">Export all my data</a>
      </section>

      <section className="panel" aria-label="Activity log">
        <h3>Activity log</h3>
        <p className="small muted">The last {events.length} actions, from you, the rules, the coach and the sync.</p>
        <table className="small">
          <tbody>
            {events.map((e) => (
              <tr key={e.id}>
                <td className="muted" style={{ whiteSpace: "nowrap" }}>{when(e.at)}</td>
                <td>{SOURCE_LABEL[e.source]}</td>
                <td><code>{e.type}</code>{typeof e.payload?.summary === "string" ? ` · ${e.payload.summary}` : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </main>
  );
}
