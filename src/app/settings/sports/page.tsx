// Settings → Sports: thresholds per sport, how each sport's load is scored,
// and the estimates from your own data.
import Link from "next/link";
import { createClient } from "@/lib/supabase/server.ts";
import { todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { fmtDayShort, fmtPace } from "@/engine/shared/format.ts";
import { loadThresholdContext, selectAll } from "@/lib/data/load.ts";
import { sportThresholdsOn, type SportProfileRow } from "@/engine/load/profiles.ts";
import { METHOD_LABEL, PRIORITY, WEIGHTS } from "@/engine/load/score.ts";
import { BIKE_LTHR_GAP, estimateFtp, FTP_DURATIONS, SWIM_LTHR_GAP, type PowerCurve } from "@/engine/metrics/sport-thresholds.ts";
import { FAMILY_LABEL, sportFamily, type SportFamily } from "@/engine/shared/sports.ts";
import { recalculateLoad, saveSportProfile } from "../actions.ts";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

export default async function SportsPage({ searchParams }: { searchParams: Promise<{ saved?: string; changed?: string; acts?: string; error?: string }> }) {
  const q = await searchParams;
  const db = await createClient();
  const { data: me } = await db.auth.getUser();
  if (!me.user) return null;
  const today = todayIso(TIME_ZONE);
  const ctx = await loadThresholdContext(db, me.user.id);
  const t = ctx.zones.length ? sportThresholdsOn(ctx.zones, ctx.profiles, today) : null;
  const powerCols = FTP_DURATIONS.map((d) => `p${d}:raw->>maxAvgPower_${d}`).join(", ");
  const rides = (await selectAll(db, "activities", `local_date, sport, ${powerCols}`, (x) => x.gte("local_date", "2020-01-01").not("raw->>avgPower", "is", null))) as Record<string, string | null>[];
  const curves: PowerCurve[] = rides
    .filter((r) => sportFamily(String(r.sport)) === "bike")
    .map((r) => ({ date: String(r.local_date), best: Object.fromEntries(FTP_DURATIONS.map((d) => [d, Number(r[`p${d}`] ?? 0)]).filter(([, w]) => (w as number) > 0)) }));
  const ftp = estimateFtp(curves, today);
  const counts = (await selectAll(db, "activities", "sport, tss_method", (x) => x.gte("local_date", "2020-01-01"))) as { sport: string; tss_method: string | null }[];
  const byFam = new Map<SportFamily, Map<string, number>>();
  for (const c of counts) {
    const f = sportFamily(c.sport);
    const m = byFam.get(f) ?? new Map<string, number>();
    m.set(c.tss_method ?? "none", (m.get(c.tss_method ?? "none") ?? 0) + 1);
    byFam.set(f, m);
  }
  const hist = (sport: "bike" | "swim") => ctx.profiles.filter((p) => p.sport === sport).slice().reverse();
  const bikeSet = ctx.profiles.some((p) => p.sport === "bike" && p.lthr);
  const swimSet = ctx.profiles.some((p) => p.sport === "swim" && p.lthr);

  return (
    <main className="narrow">
      <div className="page-head">
        <div>
          <p className="small muted" style={{ marginBottom: 4 }}><Link href="/settings">Settings</Link></p>
          <h1>Sports</h1>
          <p className="muted sub small">Thresholds per sport, and how each sport&apos;s load is scored. New values apply from today; older sessions keep the thresholds of their day.</p>
        </div>
      </div>
      {q.saved === "load" ? <p className="notice">Scored {q.acts} activities again; {q.changed} changed.</p> : q.saved ? <p className="notice">Saved. {q.changed} activities changed load.</p> : null}
      {q.error ? <p className="notice warn">Enter at least one value.</p> : null}
      {!t ? <p className="notice">Set your running zones in <Link href="/settings">Settings</Link> first; every sport starts from them.</p> : null}

      {t ? (
        <>
          <section className="panel" aria-label="Run">
            <h3>Run</h3>
            <p className="small" style={{ margin: 0 }}>
              LTHR {t.run.lthr} bpm · threshold pace {t.run.thresholdSpeedMps ? `${fmtPace(t.run.thresholdSpeedMps)}/km` : "not set"} · resting HR {t.run.restingHr}. Change them in <Link href="/settings">Settings → Zones</Link>.
            </p>
          </section>

          <section className="panel" aria-label="Bike">
            <h3>Bike</h3>
            <p className="small" style={{ marginTop: 0 }}>
              LTHR <strong>{t.bike.lthr} bpm</strong>{bikeSet ? "" : ` (default: run LTHR − ${BIKE_LTHR_GAP}, since heart rate at threshold is usually lower on the bike)`} · FTP <strong>{t.bike.ftpW ? `${t.bike.ftpW} W` : "not set"}</strong>
            </p>
            <div className="estimate small">
              <strong>Estimate from your rides: </strong>
              {ftp.ftpW ? (
                <>
                  eFTP {ftp.ftpW} W{ftp.wPrimeJ ? `, W′ ${(ftp.wPrimeJ / 1000).toFixed(1)} kJ` : ""} ({ftp.quality === "good" ? "good" : "low confidence"}). {ftp.note}
                  <span className="muted"> Best: {ftp.points.map((p) => `${p.t / 60} min ${Math.round(p.w)} W`).join(", ")}.</span>
                  <form action={saveSportProfile} style={{ display: "inline", marginLeft: 6 }}>
                    <input type="hidden" name="sport" value="bike" />
                    <input type="hidden" name="ftp" value={ftp.ftpW} />
                    <input type="hidden" name="lthr" value={t.bike.lthr} />
                    <input type="hidden" name="source" value="estimate" />
                    <button type="submit" className="quiet small-btn">Use {ftp.ftpW} W</button>
                  </form>
                </>
              ) : (
                ftp.note
              )}
            </div>
            <form action={saveSportProfile} className="row" style={{ gap: 8, marginTop: 10 }}>
              <input type="hidden" name="sport" value="bike" />
              <label className="small">LTHR <input name="lthr" inputMode="numeric" defaultValue={t.bike.lthr} style={{ width: 70 }} /></label>
              <label className="small">FTP (W) <input name="ftp" inputMode="numeric" defaultValue={t.bike.ftpW ?? ""} style={{ width: 70 }} /></label>
              <button type="submit" className="small-btn">Save bike</button>
            </form>
            <History rows={hist("bike")} />
          </section>

          <section className="panel" aria-label="Swim">
            <h3>Swim</h3>
            <p className="small" style={{ marginTop: 0 }}>
              CSS <strong>{t.swim.cssMps ? `${mmss(100 / t.swim.cssMps)} /100 m` : "not set"}</strong> · LTHR <strong>{t.swim.lthr} bpm</strong>{swimSet ? "" : ` (default: run LTHR − ${SWIM_LTHR_GAP})`}
            </p>
            <p className="small muted">CSS = 200 ÷ (your 400 m time − your 200 m time), both all-out in the pool. Without it, swims are scored from heart rate, which wrist sensors read poorly in water.</p>
            <form action={saveSportProfile} className="row" style={{ gap: 8 }}>
              <input type="hidden" name="sport" value="swim" />
              <label className="small">CSS (m:ss per 100 m) <input name="css" placeholder="1:55" defaultValue={t.swim.cssMps ? mmss(100 / t.swim.cssMps) : ""} style={{ width: 70 }} /></label>
              <label className="small">LTHR <input name="lthr" inputMode="numeric" defaultValue={t.swim.lthr} style={{ width: 70 }} /></label>
              <button type="submit" className="small-btn">Save swim</button>
            </form>
            <History rows={hist("swim")} />
          </section>
        </>
      ) : null}

      <section className="panel" aria-label="How load is scored">
        <h3>How each sport&apos;s load is scored</h3>
        <p className="small muted">The first method an activity has the data for is used. You can pick another on the activity page. Strength counts fully toward fatigue but 30% toward fitness.</p>
        <table className="small">
          <thead><tr><th>Sport</th><th>Methods, in order</th><th>Fitness / fatigue weight</th><th>Your activities</th></tr></thead>
          <tbody>
            {(Object.keys(PRIORITY) as SportFamily[]).map((f) => (
              <tr key={f}>
                <td>{FAMILY_LABEL[f]}</td>
                <td>{PRIORITY[f].map((m) => METHOD_LABEL[m]).join(" → ")}</td>
                <td>{WEIGHTS[f].fitness} / {WEIGHTS[f].fatigue}</td>
                <td className="muted">{[...(byFam.get(f) ?? new Map())].map(([m, c]) => `${c} ${m}`).join(", ") || "none"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <form action={recalculateLoad} style={{ marginTop: 10 }}>
          <button type="submit" className="quiet small-btn">Score every activity again</button>
          <span className="small muted"> Takes about 20 seconds. Saving a bike or swim threshold does this too.</span>
        </form>
      </section>
    </main>
  );
}

function History({ rows }: { rows: SportProfileRow[] }) {
  if (!rows.length) return null;
  return (
    <details style={{ marginTop: 10 }}>
      <summary className="small muted">History ({rows.length})</summary>
      <table className="small">
        <tbody>
          {rows.map((r) => (
            <tr key={r.valid_from}>
              <td>From {fmtDayShort(r.valid_from)}</td>
              <td>{r.lthr ? `LTHR ${r.lthr}` : ""}</td>
              <td>{r.ftp_w ? `FTP ${r.ftp_w} W` : ""}</td>
              <td>{r.css_s_per_100m ? `CSS ${mmss(Number(r.css_s_per_100m))}/100 m` : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
