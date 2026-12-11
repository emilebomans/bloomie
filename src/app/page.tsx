// Today: readiness, fitness/fatigue/form and the latest sessions.
// The plan card arrives in sprint 3, the charts in sprint 2.
import Link from "next/link";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server.ts";
import { syncRecent } from "@/lib/sync-recent.ts";
import { readinessFor, type HealthDay } from "@/lib/metrics/readiness.ts";
import { addDays, todayIso } from "@/lib/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";

export const dynamic = "force-dynamic";
export const maxDuration = 60; // room for the "Sync now" action

async function syncNow() {
  "use server";
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return;
  await syncRecent();
  revalidatePath("/");
}

type HealthRow = { date: string; hrv_ms: number | null; resting_hr: number | null; sleep_h: number | null };
type LoadRow = { date: string; ctl: number; atl: number; tsb: number; ramp7: number | null };
type ActivityRow = { id: number; local_date: string; name: string | null; sport: string; duration_s: number | null; distance_m: number | null; tss: number | null };

export default async function Today() {
  const supabase = await createClient();
  const today = todayIso(TIME_ZONE);

  const [health, load, activities, lastSync] = await Promise.all([
    supabase.from("daily_health").select("date, hrv_ms, resting_hr, sleep_h").gte("date", addDays(today, -61)).order("date"),
    supabase.from("daily_load").select("date, ctl, atl, tsb, ramp7").lte("date", today).order("date", { ascending: false }).limit(1),
    supabase.from("activities").select("id, local_date, name, sport, duration_s, distance_m, tss").order("start_time", { ascending: false }).limit(7),
    supabase.from("sync_runs").select("finished_at, ok").order("started_at", { ascending: false }).limit(1),
  ]);

  const history: HealthDay[] = ((health.data ?? []) as HealthRow[]).map((h) => ({
    date: h.date,
    hrvMs: num(h.hrv_ms),
    restingHr: num(h.resting_hr),
    sleepH: num(h.sleep_h),
  }));
  const r = readinessFor(today, history);
  const l = (load.data?.[0] ?? null) as LoadRow | null;
  const sync = lastSync.data?.[0] as { finished_at: string | null; ok: boolean | null } | undefined;

  return (
    <main className="narrow">
      <div className="page-head">
        <div>
          <h1>Today</h1>
          <p className="muted sub small">
            {sync?.finished_at ? `Last sync ${new Date(sync.finished_at).toLocaleString("en-GB", { timeZone: TIME_ZONE })}${sync.ok ? "" : " (failed)"}` : "Not synced yet"}
          </p>
        </div>
        <form action={syncNow}>
          <button type="submit">Sync now</button>
        </form>
      </div>

      <section className="panel" aria-label="Readiness">
        <h3>Recovery</h3>
        <div className="stats">
          <Card title="HRV" unit="ms" value={r.hrv.value} note={r.hrv.bandLow !== null ? `normal ${r.hrv.bandLow} to ${r.hrv.bandHigh}` : "needs 14 nights"} warn={r.hrv.status === "below"} />
          <Card title="Resting HR" unit="bpm" value={r.restingHr.value} note={r.restingHr.delta !== null ? `${signed(r.restingHr.delta)} vs 30-day` : ""} warn={r.flags.includes("rhr_elevated")} />
          <Card title="Sleep" unit="h" value={r.sleepH} note="" warn={r.flags.includes("short_sleep")} />
        </div>
        <p className="small" style={{ marginTop: 12, marginBottom: 0 }}><Link href={`/metrics/${today}`}>Log how you feel today</Link></p>
      </section>

      <section className="panel" aria-label="Training load">
        <h3>Training load</h3>
        <div className="stats">
          <Card title="Fitness (CTL)" unit="" value={l?.ctl ?? null} note={l?.ramp7 != null ? `${signed(Number(l.ramp7))} this week` : ""} />
          <Card title="Fatigue (ATL)" unit="" value={l?.atl ?? null} note="" />
          <Card title="Form (TSB)" unit="" value={l?.tsb ?? null} note="" warn={l !== null && Number(l.tsb) < -30} />
        </div>
      </section>

      <h2>Latest sessions</h2>
      <div className="panel table-wrap">
        <table>
          <thead>
            <tr><th>Session</th><th>Date</th><th>Time</th><th>Distance</th><th>TSS</th></tr>
          </thead>
          <tbody>
            {((activities.data ?? []) as ActivityRow[]).map((a) => (
              <tr key={a.id}>
                <td><Link href={`/activity/${a.id}`}>{a.name ?? a.sport}</Link></td>
                <td>{a.local_date.slice(5)}</td>
                <td>{a.duration_s ? `${Math.round(Number(a.duration_s) / 60)} min` : ""}</td>
                <td>{a.distance_m ? `${(Number(a.distance_m) / 1000).toFixed(1)} km` : ""}</td>
                <td>{a.tss !== null ? Math.round(Number(a.tss)) : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}

function Card(p: { title: string; unit: string; value: number | null; note: string; warn?: boolean }) {
  return (
    <div className={`stat${p.warn ? " warn" : ""}`}>
      <div className="k">{p.title}</div>
      <div className="v">
        {p.value === null ? "–" : Math.round(Number(p.value) * 10) / 10}
        {p.value !== null && p.unit ? <small>{p.unit}</small> : null}
      </div>
      <div className="small muted">{p.note}</div>
    </div>
  );
}

function num(v: unknown): number | null {
  return v === null || v === undefined ? null : Number(v);
}

function signed(n: number): string {
  return `${n > 0 ? "+" : ""}${Math.round(n * 10) / 10}`;
}
