// Season replay: each block of the season with before-and-after markers, a
// short story, and the coach's forecasts for that block.
import Link from "next/link";
import { createClient } from "@/lib/supabase/server.ts";
import { todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { activePlan } from "@/lib/data/plan.ts";
import { blockStory, type Marker, type SeasonBlock } from "@/engine/plan/season.ts";
import { fmtDayShort, fmtDuration } from "@/engine/shared/format.ts";

export const dynamic = "force-dynamic";

const r1 = (v: number | null) => (v === null ? null : Math.round(v * 10) / 10);

export default async function SeasonPage() {
  const db = await createClient();
  const today = todayIso(TIME_ZONE);
  const plan = await activePlan(db);
  const blocks = ((plan?.settings as { season?: { blocks: SeasonBlock[]; skipped: { race: { name: string }; why: string }[] } } | undefined)?.season) ?? null;

  const replays = await Promise.all(
    (blocks?.blocks ?? []).map(async (b) => {
      const started = b.start <= today;
      const endDay = b.end < today ? b.end : today;
      const [ctlA, ctlB, estA, estB, sessions, acts, fc, race] = await Promise.all([
        db.from("daily_load").select("ctl").lte("date", b.start).order("date", { ascending: false }).limit(1),
        db.from("daily_load").select("ctl").lte("date", endDay).order("date", { ascending: false }).limit(1),
        db.from("threshold_estimates").select("lt2_mps").eq("quality", "good").lte("date", b.start).order("date", { ascending: false }).limit(1),
        db.from("threshold_estimates").select("lt2_mps").eq("quality", "good").lte("date", endDay).order("date", { ascending: false }).limit(1),
        db.from("plan_sessions").select("date, status").gte("date", b.start).lte("date", endDay).neq("session_type", "rest"),
        db.from("activities").select("local_date").gte("local_date", b.start).lte("local_date", endDay),
        db.from("forecasts").select("hit").gte("target_date", b.start).lte("target_date", endDay).not("hit", "is", null),
        b.race ? db.from("activities").select("duration_s").eq("local_date", b.race.date) : Promise.resolve({ data: [] }),
      ]);
      const v = (r: { data: unknown[] | null }, k: string) => {
        const x = (r.data?.[0] as Record<string, unknown> | undefined)?.[k];
        return x === undefined || x === null ? null : Number(x);
      };
      const paceA = v(estA, "lt2_mps");
      const paceB = v(estB, "lt2_mps");
      const markers: Marker[] = [
        { label: "Fitness (CTL)", before: r1(v(ctlA, "ctl")), after: r1(v(ctlB, "ctl")), unit: "", better: "up" },
        { label: "Threshold pace (s/km)", before: paceA ? Math.round(1000 / paceA) : null, after: paceB ? Math.round(1000 / paceB) : null, unit: " s/km", better: "down" },
      ];
      const ps = (sessions.data ?? []) as { date: string; status: string }[];
      const doneDays = new Set(((acts.data ?? []) as { local_date: string }[]).map((a) => a.local_date));
      const done = { planned: ps.length, completed: ps.filter((p) => p.status === "done" || doneDays.has(p.date)).length };
      const hits = (fc.data ?? []) as { hit: boolean }[];
      const raceTime = ((race.data ?? []) as { duration_s: number | null }[]).reduce((a, x) => a + Number(x.duration_s ?? 0), 0);
      return { b, started, finished: b.end < today, markers, done, story: started ? blockStory({ ...b, end: endDay }, markers, done) : null, forecasts: hits.length ? `${hits.filter((h) => h.hit).length} of ${hits.length} forecasts inside their band` : null, raceTime };
    }),
  );

  return (
    <main className="narrow">
      <div className="page-head">
        <div>
          <p className="small muted" style={{ marginBottom: 4 }}><Link href="/plan/season#season">Plan</Link></p>
          <h1>Season replay</h1>
          <p className="muted sub small">Each block with where you started and where you ended, from your data.</p>
        </div>
      </div>
      {!blocks ? <p className="notice">No season yet. Build one under <Link href="/plan/season#season">Plan → Season</Link>.</p> : null}
      {blocks?.skipped.length ? <p className="notice small">Left out: {blocks.skipped.map((s) => `${s.race.name} (${s.why})`).join(" ")}</p> : null}
      {replays.map(({ b, started, finished, markers, story, forecasts, raceTime, done }) => (
        <section className="panel" key={b.start} aria-label={`${b.kind} block`}>
          <div className="chart-head">
            <h3>{b.kind === "build" ? `Build to ${b.race?.name}` : "Recovery"}</h3>
            <span className="small muted">{fmtDayShort(b.start)} to {fmtDayShort(b.end)} · {finished ? "finished" : started ? "in progress" : "ahead"}</span>
          </div>
          {started ? (
            <>
              <p style={{ margin: "6px 0" }}>{story}</p>
              <table className="small">
                <thead><tr><th></th><th>Start</th><th>{finished ? "End" : "Now"}</th></tr></thead>
                <tbody>
                  {markers.map((m) => (
                    <tr key={m.label}><td>{m.label}</td><td>{m.before ?? "–"}</td><td>{m.after ?? "–"}</td></tr>
                  ))}
                  <tr><td>Sessions done</td><td colSpan={2}>{done.completed} of {done.planned}</td></tr>
                  {b.race && finished && raceTime ? <tr><td>Race day</td><td colSpan={2}>{fmtDuration(raceTime)} recorded</td></tr> : null}
                </tbody>
              </table>
              {forecasts ? <p className="small muted">Coach&apos;s track record in this block: {forecasts}.</p> : null}
            </>
          ) : (
            <p className="small muted" style={{ margin: "6px 0 0" }}>Starts {fmtDayShort(b.start)}: {b.kind === "build" ? `from ${b.startHours} h a week, peaking at ${b.peakHours} h.` : `easy, about ${b.peakHours} h a week.`}</p>
          )}
        </section>
      ))}
      <p className="small muted">Markers come from your daily fitness and the rolling threshold estimate on the block&apos;s first and last day.</p>
    </main>
  );
}
