// Settings → Calendar: planned sessions as meeting invites in your work calendar.
import Link from "next/link";
import { createClient } from "@/lib/supabase/server.ts";
import { getCalendarSettings, mailConfig } from "@/lib/calendar/invites.ts";
import { DEFAULT_CALENDAR, type Family } from "@/engine/calendar/block.ts";
import { saveCalendar, syncCalendarNow } from "./actions.ts";

export const dynamic = "force-dynamic";

const FAM_LABEL: Record<Family, string> = { run: "Run", bike: "Bike", swim: "Swim (pool)", strength: "Strength (gym)", other: "Other" };

export default async function CalendarSettings({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string; synced?: string }> }) {
  const q = await searchParams;
  const db = await createClient();
  const [s, invRes, msgRes] = await Promise.all([
    getCalendarSettings(db),
    db.from("calendar_invites").select("id, session_id, sequence, status, start_at, end_at, partstat, last_sent_at, last_error").order("start_at", { ascending: true }).gte("end_at", new Date().toISOString()).limit(20),
    db.from("calendar_messages").select("received_at, method, partstat, outcome").order("received_at", { ascending: false }).limit(10),
  ]);
  const cfg = mailConfig();
  const invites = (invRes.data ?? []) as { id: number; session_id: number | null; sequence: number; status: string; start_at: string; end_at: string; partstat: string | null; last_sent_at: string | null; last_error: string | null }[];
  const msgs = (msgRes.data ?? []) as { received_at: string; method: string | null; partstat: string | null; outcome: string }[];
  const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { timeZone: "Europe/Brussels", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  return (
    <main className="narrow">
      <div className="page-head">
        <div>
          <p className="small muted" style={{ marginBottom: 4 }}><Link href="/settings">Settings</Link></p>
          <h1>Work calendar</h1>
          <p className="muted sub">Each planned session arrives in your work calendar as a meeting invite.</p>
        </div>
      </div>
      {q.saved ? <p className="notice" role="status">Saved. Invites follow within a minute of the next plan change, and every morning.</p> : null}
      {q.synced ? <p className="notice" role="status">{q.synced}</p> : null}
      {q.error ? <p className="notice warn" role="alert">{q.error}</p> : null}
      {!cfg.ok ? <p className="notice warn">Sending isn&apos;t set up yet: add {cfg.missing.join(" and ")} in Vercel (see How it works below).</p> : null}

      <section className="panel">
        <form action={saveCalendar} className="form-grid">
          <div className="field" style={{ gridColumn: "1 / -1" }}>
            <label><input type="checkbox" name="enabled" defaultChecked={s.enabled} /> Send planned sessions as invites</label>
          </div>
          <div className="field"><label htmlFor="c-email">Work address</label><input id="c-email" name="work_email" type="email" defaultValue={s.workEmail ?? ""} placeholder="you@company.com" /></div>
          <div className="field"><label htmlFor="c-title">Event title</label><input id="c-title" name="title" defaultValue={s.title} maxLength={60} /></div>
          <div className="field"><label><input type="checkbox" name="show_name" defaultChecked={s.showSessionName} /> Add the session name (&quot;{s.title} · Easy run 45 min&quot;)</label></div>
          <div className="field"><label><input type="checkbox" name="private" defaultChecked={s.private} /> Private (colleagues see only busy)</label></div>
          <div className="field"><label htmlFor="c-loc">Location (optional)</label><input id="c-loc" name="location" defaultValue={s.location ?? ""} maxLength={120} /></div>
          <div className="field"><label htmlFor="c-h">Days ahead</label><input id="c-h" name="horizon" inputMode="numeric" defaultValue={s.horizonDays} /></div>

          <fieldset className="field" style={{ gridColumn: "1 / -1" }}>
            <legend className="small">Default start times (a session without its own time)</legend>
            <div className="row" style={{ gap: 12 }}>
              <label className="small">Morning <input type="time" name="time_am" defaultValue={s.times.am} /></label>
              <label className="small">Afternoon <input type="time" name="time_pm" defaultValue={s.times.pm} /></label>
              <label className="small">Any time <input type="time" name="time_single" defaultValue={s.times.single} /></label>
            </div>
          </fieldset>

          <fieldset className="field" style={{ gridColumn: "1 / -1" }}>
            <legend className="small">Time around the workout, in minutes. The workout itself includes its warm-up and cool-down.</legend>
            <div className="table-wrap">
              <table className="splits">
                <thead><tr><th>Sport</th><th>Before (changing, travel)</th><th>After (stretch, shower, travel)</th></tr></thead>
                <tbody>
                  {(Object.keys(FAM_LABEL) as Family[]).map((k) => (
                    <tr key={k}>
                      <td>{FAM_LABEL[k]}</td>
                      <td><input name={`${k}_before`} inputMode="numeric" defaultValue={s.buffers[k].before} style={{ width: 70 }} aria-label={`${FAM_LABEL[k]} before`} /></td>
                      <td><input name={`${k}_after`} inputMode="numeric" defaultValue={s.buffers[k].after} style={{ width: 70 }} aria-label={`${FAM_LABEL[k]} after`} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="small muted">Defaults: run {DEFAULT_CALENDAR.buffers.run.before} + {DEFAULT_CALENDAR.buffers.run.after}, gym {DEFAULT_CALENDAR.buffers.strength.before} + {DEFAULT_CALENDAR.buffers.strength.after}, pool {DEFAULT_CALENDAR.buffers.swim.before} + {DEFAULT_CALENDAR.buffers.swim.after}. A hand-made threshold, hard or race session gets a warm-up and cool-down added around the time you gave.</p>
          </fieldset>
          <div className="field"><button type="submit">Save</button></div>
        </form>
        <form action={syncCalendarNow} style={{ marginTop: 8 }}>
          <button type="submit" className="quiet small-btn">Send or update invites now</button>
        </form>
      </section>

      <section className="panel">
        <h3>Invites</h3>
        {invites.length ? (
          <div className="table-wrap">
            <table className="splits">
              <thead><tr><th>When</th><th>Status</th><th>Your answer</th><th>Version</th></tr></thead>
              <tbody>
                {invites.map((i) => (
                  <tr key={i.id}>
                    <td>{i.session_id ? <Link href={`/plan/session/${i.session_id}`}>{when(i.start_at)}</Link> : when(i.start_at)}</td>
                    <td>{i.last_error ? <span className="warn" title={i.last_error}>failed</span> : i.status}</td>
                    <td>{i.partstat ? i.partstat.toLowerCase() : "—"}</td>
                    <td>{i.sequence}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="small muted" style={{ margin: 0 }}>None sent yet.</p>}
        {msgs.length ? (
          <>
            <h3 style={{ marginTop: 12 }}>Answers from Outlook</h3>
            <ul className="small">{msgs.map((m, i) => <li key={i}>{when(m.received_at)}: {m.method === "COUNTER" ? "new time proposed" : m.partstat ? m.partstat.toLowerCase() : m.method ?? "email"} → {m.outcome}</li>)}</ul>
          </>
        ) : null}
      </section>

      <section className="panel">
        <h3>How it works</h3>
        <ul className="small">
          <li>Each session is one meeting invite from Bloomie to your work address. A change re-sends it (Outlook updates the same event); a removed session cancels it.</li>
          <li><strong>To move a session from Outlook:</strong> open it and use <em>Propose new time</em>. Bloomie checks the plan&apos;s rules, moves the session (shortening it if the slot is tight) and sends the updated invite. If the rules don&apos;t allow it, the planned time stays and you get an email saying why.</li>
          <li><strong>Declining</strong> tells Bloomie you can&apos;t make it; the session shows on Today to reschedule.</li>
          <li>The invite holds no health data. Marked private, colleagues see only that you&apos;re busy.</li>
          <li>Setup, once: a domain verified in Resend; in Vercel <code>RESEND_API_KEY</code>, <code>CALENDAR_FROM</code> (for example <code>Bloomie &lt;plan@yourdomain.be&gt;</code>); for answers, receiving on that domain in Resend, a webhook to <code>/api/calendar/inbound</code> for <code>email.received</code>, and its secret as <code>RESEND_WEBHOOK_SECRET</code>.</li>
        </ul>
      </section>
    </main>
  );
}
