// The coach's track record: forecasts against what happened, and how accepted
// proposals turned out. Trust is earned in the open.
import Link from "next/link";
import { createClient } from "@/lib/supabase/server.ts";
import { todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { trackRecord } from "@/lib/data/record.ts";

export const dynamic = "force-dynamic";

const KIND = { hrv_7d: { label: "HRV, 7-day mean, 14 days ahead", unit: "ms" }, ctl: { label: "Fitness (CTL) 14 days ahead, if the plan is done", unit: "" } } as const;

export default async function RecordPage() {
  const db = await createClient();
  const today = todayIso(TIME_ZONE);
  const r = await trackRecord(db, today);
  return (
    <main className="narrow">
      <div className="page-head">
        <div>
          <p className="small muted" style={{ marginBottom: 4 }}><Link href="/coach">Coach</Link></p>
          <h1>The coach&apos;s track record</h1>
          <p className="muted sub small">Every forecast is saved the night it&apos;s made and scored when its day comes. An 80% band should catch about 8 in 10.</p>
        </div>
      </div>

      {r.byKind.map((k) => {
        const meta = KIND[k.kind as keyof typeof KIND] ?? { label: "Triathlon finish time (s), made each Monday", unit: "s" };
        return (
          <section className="panel" key={k.kind} aria-label={meta.label}>
            <div className="chart-head">
              <h3>{meta.label}</h3>
              <span className="small muted">{k.n ? `${Math.round((k.rate ?? 0) * 100)}% inside the band, ${k.n} scored, average miss ${k.meanAbsError!.toFixed(1)}${meta.unit ? ` ${meta.unit}` : ""}` : "None scored yet"}</span>
            </div>
            {k.recent.length ? (
              <table className="small">
                <thead><tr><th>Made</th><th>For</th><th>Said</th><th>Band</th><th>Was</th><th></th></tr></thead>
                <tbody>
                  {k.recent.map((f) => (
                    <tr key={`${f.madeOn}-${f.targetDate}`}>
                      <td>{f.madeOn}</td><td>{f.targetDate}</td><td>{f.predicted.toFixed(1)}</td><td>{f.low.toFixed(1)}–{f.high.toFixed(1)}</td><td>{f.actual!.toFixed(1)}</td>
                      <td>{f.hit ? "inside" : <span className="warn">outside</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <p className="small muted" style={{ margin: 0 }}>The first ones are scored 14 days after the nightly job starts saving them.</p>}
          </section>
        );
      })}
      {r.pending ? <p className="small muted">{r.pending} forecasts waiting for their day.</p> : null}

      <section className="panel" aria-label="Proposals">
        <h3>Accepted proposals</h3>
        {r.proposals.length ? (
          <table className="small">
            <tbody>
              {r.proposals.map((p) => (
                <tr key={p.at}>
                  <td className="muted" style={{ whiteSpace: "nowrap" }}>{p.at.slice(0, 10)}</td>
                  <td>{p.summary}</td>
                  <td>{p.outcome === "kept to" ? "Kept to" : p.outcome === "not kept" ? <span className="warn">Not kept</span> : p.outcome === "undone" ? "Undone" : "Still ahead"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="small muted" style={{ margin: 0 }}>No coach proposals accepted in the last 90 days.</p>}
        <p className="small muted" style={{ marginBottom: 0 }}>Kept to: every session the change touched that is now past was done.</p>
      </section>
    </main>
  );
}
