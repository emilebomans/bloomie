// Race-day sheet: target, pacing per leg with splits, and fueling per hour.
// Printable (the nav and buttons hide on paper).
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server.ts";
import { daysBetween, todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { fmtDayLong } from "@/engine/shared/format.ts";
import { num } from "@/engine/shared/format.ts";
import { loadEfforts } from "@/lib/data/peaks.ts";
import { latestZones, hrBands } from "@/lib/data/zones.ts";
import { planZonesFull, triContext, triPredictionFor } from "@/lib/data/tri.ts";
import { predictRace, fmtRaceTime } from "@/engine/predict/race.ts";
import { RACE_EST } from "@/engine/plan/triathlon.ts";
import { runSheet, triSheet, type RaceSheet } from "@/engine/predict/raceday.ts";
import { PrintButton } from "@/components/PrintButton.tsx";

export const dynamic = "force-dynamic";

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
const clock = (min: number) => (min >= 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")}` : `${min} min`);

export default async function RaceSheetPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = await createClient();
  const today = todayIso(TIME_ZONE);
  const { data } = await db.from("events").select("id, name, date, priority, distance_m, goal_time_s, kind").eq("id", Number(id)).maybeSingle();
  const e = data as { id: number; name: string; date: string; priority: string; distance_m: number | null; goal_time_s: number | null; kind: string | null } | null;
  if (!e) notFound();
  const [estRes, efforts, zones, pz, weightRes] = await Promise.all([
    db.from("threshold_estimates").select("date, cs_mps, d_prime_m, cs_se_pct").eq("quality", "good").lte("date", today).order("date", { ascending: false }).limit(1),
    loadEfforts(db),
    latestZones(db),
    planZonesFull(db),
    db.from("daily_log").select("weight_kg").not("weight_kg", "is", null).order("date", { ascending: false }).limit(1),
  ]);
  const est = estRes.data?.[0] as { date: string; cs_mps: number; d_prime_m: number; cs_se_pct: number | null } | undefined;
  const cs = est && num(est.cs_mps) ? { date: est.date, csMps: num(est.cs_mps) as number, dPrimeM: num(est.d_prime_m) ?? 150, seCsPct: num(est.cs_se_pct) } : null;
  const lthr = hrBands(zones).lthr;
  const weightKg = num((weightRes.data?.[0] as { weight_kg: number } | undefined)?.weight_kg) ?? null;
  const kind = e.kind ?? "run";

  let sheet: RaceSheet | null = null;
  let why = "";
  if (kind in RACE_EST) {
    const k = kind as keyof typeof RACE_EST;
    const p = await triPredictionFor(db, k, today, cs, efforts, await triContext(db, today));
    if (p) sheet = triSheet({ name: e.name, date: e.date, goal: num(e.goal_time_s), p, legsKm: RACE_EST[k].legs, lthr, bikeLthr: pz.bikeLthr ?? lthr - 7, ftpW: pz.ftpW ?? null, weightKg });
    else why = "There's no run threshold estimate yet, so the run leg (and the sheet) can't be worked out.";
  } else if (e.distance_m) {
    const p = predictRace(Number(e.distance_m), cs, efforts, today);
    if (p) sheet = runSheet({ name: e.name, date: e.date, distanceM: Number(e.distance_m), goal: num(e.goal_time_s), p, lthr, weightKg });
    else why = "There's no threshold estimate or recent best effort to predict from yet.";
  } else why = "This event has no distance.";

  const d = daysBetween(today, e.date);
  return (
    <main className="narrow race-sheet">
      <div className="page-head">
        <div>
          <p className="small muted no-print" style={{ marginBottom: 4 }}><Link href="/plan/events">Plan</Link></p>
          <h1>{e.name}</h1>
          <p className="muted sub">{fmtDayLong(e.date)}{d >= 0 ? ` · ${d === 0 ? "today" : `${d} day${d === 1 ? "" : "s"} to go`}` : ""}</p>
        </div>
        <PrintButton />
      </div>
      {!sheet ? <p className="notice warn">{why}</p> : (
        <>
          <section className="panel">
            <div className="stats">
              <div className="stat"><div className="k">Target</div><div className="v">{fmtRaceTime(sheet.targetSeconds)}</div><div className="small muted">{sheet.targetSource === "goal" ? "your goal" : "predicted today"}</div></div>
              {sheet.range ? <div className="stat"><div className="k">Predicted range</div><div className="v" style={{ fontSize: 20 }}>{fmtRaceTime(sheet.range[0])} – {fmtRaceTime(sheet.range[1])}</div><div className="small muted">from training up to today</div></div> : null}
              {e.goal_time_s && sheet.targetSource === "prediction" ? <div className="stat warn"><div className="k">Your goal</div><div className="v" style={{ fontSize: 20 }}>{fmtRaceTime(Number(e.goal_time_s))}</div><div className="small muted">outside the predicted range, so the sheet paces the prediction</div></div> : null}
            </div>
          </section>

          <h2>Pacing</h2>
          {sheet.legs.map((l) => (
            <section className="panel" key={l.leg}>
              <div className="chart-head">
                <h3>{l.leg}</h3>
                <span><strong>{l.target}</strong> <span className="muted small">· {fmtRaceTime(l.seconds)}</span></span>
              </div>
              <ul className="small" style={{ margin: "4px 0 8px" }}>{l.guide.map((g) => <li key={g}>{g}</li>)}</ul>
              {l.splits.length ? (
                <div className="table-wrap">
                  <table className="splits">
                    <thead><tr><th>Mark</th><th>Clock</th><th>Pace</th></tr></thead>
                    <tbody>{l.splits.map((s) => <tr key={s.label}><td>{s.label}</td><td>{fmtRaceTime(s.at)}</td><td>{mmss(s.pace)}/km</td></tr>)}</tbody>
                  </table>
                </div>
              ) : null}
            </section>
          ))}

          <h2>Fueling</h2>
          <section className="panel">
            <dl className="kv">
              <dt>Carbohydrate</dt><dd>{sheet.fuel.carbsPerHour[1] ? `${sheet.fuel.carbsPerHour[0]}–${sheet.fuel.carbsPerHour[1]} g an hour` : "None needed at this length"}</dd>
              <dt>Fluid</dt><dd>{sheet.fuel.fluidPerHourMl[1] ? `${sheet.fuel.fluidPerHourMl[0]}–${sheet.fuel.fluidPerHourMl[1]} ml an hour, to thirst` : "To thirst"}</dd>
              {sheet.fuel.sodiumPerHourMg ? (<><dt>Sodium</dt><dd>{sheet.fuel.sodiumPerHourMg[0]}–{sheet.fuel.sodiumPerHourMg[1]} mg an hour</dd></>) : null}
            </dl>
            <h3 style={{ marginTop: 12 }}>Before</h3>
            <ul className="small">{sheet.fuel.before.map((b) => <li key={b}>{b}</li>)}</ul>
            {sheet.fuel.during.length ? (
              <>
                <h3>During</h3>
                <div className="table-wrap">
                  <table className="splits">
                    <thead><tr><th>At</th><th>Take</th></tr></thead>
                    <tbody>{sheet.fuel.during.map((x) => <tr key={x.at}><td>{clock(x.at)}</td><td>{x.what}</td></tr>)}</tbody>
                  </table>
                </div>
              </>
            ) : null}
            <ul className="small muted" style={{ marginTop: 8 }}>{sheet.fuel.notes.map((n) => <li key={n}>{n}</li>)}</ul>
            {!weightKg ? <p className="small muted no-print">Log your weight on a Metrics day to see grams instead of grams per kg.</p> : null}
          </section>
          <p className="small muted">Sources: Jeukendrup 2014 (carbohydrate during exercise); Thomas, Erdman &amp; Burke 2016 (ACSM nutrition and athletic performance); Sawka et al. 2007 (ACSM fluid replacement); Guest et al. 2021 (ISSN caffeine). Pacing from your prediction (critical speed and best recent efforts{kind in RACE_EST ? "; swim CSS, bike FTP or ride speed, and your bricks" : ""}).</p>
        </>
      )}
    </main>
  );
}
