// Settings → Connections: every app Bloomie uses, whether it's set up, and a test.
import Link from "next/link";
import { createClient } from "@/lib/supabase/server.ts";
import { CONNECTIONS, type Connection } from "@/lib/connections.ts";
import { claudeSpend } from "@/lib/coach/budget.ts";
import { getWatchSettings, WATCH_DEFAULTS } from "@/lib/watch/push.ts";
import { todayIso } from "@/engine/metrics/dates.ts";
import { fmtDayShort } from "@/engine/shared/format.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { saveWatch, testNow } from "./actions.ts";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function ConnectionsPage({ searchParams }: { searchParams: Promise<{ id?: string; ok?: string; msg?: string }> }) {
  const q = await searchParams;
  const db = await createClient();
  const today = todayIso(TIME_ZONE);
  const [spend, watch, pushes] = await Promise.all([
    claudeSpend(db, today).catch(() => null),
    getWatchSettings(db).catch(() => WATCH_DEFAULTS),
    db.from("workout_pushes").select("external_id, date, title").eq("status", "active").gte("date", today).order("date").limit(20),
  ]);
  const sent = (pushes.data ?? []) as { external_id: string; date: string; title: string | null }[];
  const isSet = (c: Connection) => c.keys.every((k) => Boolean(process.env[k]));

  const card = (c: Connection) => (
    <section key={c.id} id={c.id} className="panel" aria-label={c.name}>
      <div className="row" style={{ justifyContent: "space-between", alignItems: "baseline" }}>
        <h3>{c.name}</h3>
        <span className="small muted">{!c.keys.length ? "No key needed" : isSet(c) ? "Key set" : "Not set up"}</span>
      </div>
      <p className="small" style={{ marginTop: 0 }}>{c.does}</p>
      {q.id === c.id && q.msg ? <p className={`notice${q.ok === "1" ? "" : " warn"}`} role="status">{q.msg}</p> : null}
      {c.id === "claude" && isSet(c) ? (
        <p className="small">{spend ? <>This month: <strong>${spend.spent.toFixed(2)}</strong> of ${spend.cap.toFixed(2)}.</> : <span className="warn">Spending can&apos;t be read, so Claude is paused.</span>}</p>
      ) : null}
      {c.keys.length && !isSet(c) ? (
        <>
          {c.setup.length ? <ol className="small">{c.setup.map((s) => <li key={s}>{s}</li>)}</ol> : null}
          <p className="small muted">Then add {c.keys.map((k, i) => <span key={k}>{i ? " and " : ""}<code>{k}</code></span>)}{c.optionalKeys ? <> (optional: {c.optionalKeys.map((k, i) => <span key={k}>{i ? ", " : ""}<code>{k}</code></span>)})</> : null}.</p>
        </>
      ) : null}
      {c.id === "intervals" && isSet(c) ? (
        <form action={saveWatch} className="row" style={{ gap: 12, margin: "8px 0" }}>
          <label className="small"><input type="checkbox" name="enabled" defaultChecked={watch.enabled} /> Send planned workouts to the watch</label>
          <label className="small">Days ahead <input name="days" type="number" min={1} max={14} defaultValue={watch.days} style={{ width: 60 }} /></label>
          <button type="submit" className="small-btn">Save and send</button>
        </form>
      ) : null}
      {c.id === "intervals" && sent.length ? <ul className="small">{sent.map((s) => <li key={s.external_id}>{fmtDayShort(s.date)}: {s.title}</li>)}</ul> : null}
      <div className="row" style={{ gap: 8 }}>
        {isSet(c) ? (
          <form action={testNow}>
            <input type="hidden" name="id" value={c.id} />
            <button type="submit" className="quiet small-btn">Test</button>
          </form>
        ) : null}
        {c.link ? <a className="button quiet small-btn" href={c.link.href} target="_blank" rel="noreferrer">{c.link.label}</a> : null}
        {c.settings ? <Link className="button quiet small-btn" href={c.settings.href}>{c.settings.label}</Link> : null}
      </div>
    </section>
  );

  return (
    <main className="narrow">
      <div className="page-head">
        <div>
          <p className="small muted" style={{ marginBottom: 4 }}><Link href="/settings">Settings</Link></p>
          <h1>Connections</h1>
          <p className="muted sub">The apps Bloomie works with. Keys live in Vercel (Settings → Environment Variables, then redeploy) or in <code>.env.local</code> on your Mac, never in the app itself.</p>
        </div>
      </div>
      {CONNECTIONS.filter((c) => c.group === "main").map(card)}
      <h2>Also used</h2>
      {CONNECTIONS.filter((c) => c.group === "extra").map(card)}
    </main>
  );
}
