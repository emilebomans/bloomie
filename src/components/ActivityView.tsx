import Link from "next/link";
import type { Split } from "@/engine/shared/intensity.ts";
import { intensitySplit } from "@/engine/shared/intensity.ts";
import { sportFamily, sportLabel } from "@/engine/shared/sports.ts";
import { fmtDayLong, fmtDuration, fmtKm, fmtNum, fmtPace, num } from "@/engine/shared/format.ts";
import type { Stream } from "@/lib/stream.ts";
import { Ribbon } from "@/components/Ribbon.tsx";
import { SeriesPanel } from "@/components/Charts.tsx";
import type { SessionRow } from "@/lib/data/plan.ts";
import { sessionWorkout } from "@/lib/data/plan.ts";
import type { PlanZones } from "@/engine/plan/library.ts";
import { COMPLIANCE_LABEL, type Match } from "@/engine/plan/compliance.ts";
import { WorkoutSteps } from "@/components/plan/WorkoutDetail.tsx";

export type Activity = {
  id: number;
  local_date: string;
  start_time: string;
  name: string | null;
  sport: string;
  duration_s: number | null;
  moving_s: number | null;
  distance_m: number | null;
  avg_hr: number | null;
  max_hr: number | null;
  avg_speed_mps: number | null;
  gap_speed_mps: number | null;
  elevation_gain_m: number | null;
  tss: number | null;
  tss_method: string | null;
  fit_path: string | null;
  calories: string | null;
  power: string | null;
  elev_loss: string | null;
  cadence: string | null;
};
export type Lap = { lap_index: number; duration_s: number | null; distance_m: number | null; avg_hr: number | null; max_hr: number | null; avg_speed_mps: number | null; intensity: string | null };
export type Log = { feel: number | null; rpe: number | null; comments: string | null; private_notes: string | null; tags: string[]; shoe_id: number | null };

const FEEL = ["Very weak", "Weak", "Normal", "Strong", "Very strong"];

export type ActivityData = {
  a: Activity;
  laps: Lap[];
  log: Log | null;
  lactate: Map<number, number>;
  shoes: { id: number; name: string; retired: boolean }[];
  bands: { lthr: number; lt1: number };
  stream: Stream | null;
  saved: boolean;
  action: (formData: FormData) => void | Promise<void>;
  medals?: { category: string; window: string; rank: 1 | 2 | 3 }[];
  planned?: { s: SessionRow; z: PlanZones; match: Match };
  /** How this session's load was worked out, with the override menu. */
  loadPanel?: React.ReactNode;
  /** Title, two-sentence summary and note (Sprint 11). */
  summaryCard?: React.ReactNode;
  /** Edit and delete for a workout added by hand (Sprint 15). */
  manual?: React.ReactNode;
  /** Intervals, planned against actual bands, decoupling, W′ balance. */
  analysis?: React.ReactNode;
  /** Sets, RPE and progress for strength sessions. */
  strength?: React.ReactNode;
};

export function ActivityView({ a, laps, log, lactate, shoes, bands, stream, saved, action, medals = [], planned, loadPanel, summaryCard, analysis, strength, manual }: ActivityData) {
  const split: Split = intensitySplit(laps, bands.lthr, bands.lt1);
  const fam = sportFamily(a.sport);
  const isRun = fam === "run";
  const dur = num(a.duration_s);
  const tss = num(a.tss);
  const intensityFactor = tss && dur ? Math.sqrt(tss / ((dur / 3600) * 100)) : null;
  const power = num(a.power);
  const kj = power && dur ? (power * dur) / 1000 : null;
  const time = new Date(a.start_time).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Brussels" });

  const hrBandsChart = [
    { from: 60, to: bands.lt1, color: "var(--easy)" },
    { from: bands.lt1, to: bands.lthr, color: "var(--threshold)" },
    { from: bands.lthr, to: 230, color: "var(--hard)" },
  ];

  return (
    <main>
      <div className="page-head">
        <div>
          <p className="small muted" style={{ marginBottom: 4 }}>
            <Link href={`/calendar?m=${a.local_date.slice(0, 7)}`}>Calendar</Link>
          </p>
          <h1>{a.name ?? sportLabel(a.sport)}</h1>
          <p className="muted sub">
            {fmtDayLong(a.local_date)} at {time}, {sportLabel(a.sport)}
          </p>
          {medals.length ? (
            <div className="badges" aria-label="Peak performances in this workout">
              {medals.map((m) => (
                <Link key={m.category} href="/metrics/peaks" className="badge" style={{ textDecoration: "none" }}>
                  <span className={`medal m${m.rank}`}>{m.rank}</span>
                  {m.category}, {m.window.toLowerCase()}
                </Link>
              ))}
            </div>
          ) : null}
        </div>
      </div>

      <div className="split">
        <div>
          {manual}
          {summaryCard}
          <section className="panel" aria-label="Stats">
            <div className="stats">
              <Stat k="Duration" v={fmtDuration(dur)} />
              {a.distance_m ? <Stat k="Distance" v={fmtKm(num(a.distance_m), 2)} /> : null}
              {isRun && a.avg_speed_mps ? <Stat k="Average pace" v={fmtPace(num(a.avg_speed_mps))} unit="/km" /> : null}
              {isRun && a.gap_speed_mps ? <Stat k="Grade-adjusted" v={fmtPace(num(a.gap_speed_mps))} unit="/km" /> : null}
              {!isRun && a.avg_speed_mps && Number(a.distance_m) > 0 ? <Stat k="Average speed" v={fmtNum(Number(a.avg_speed_mps) * 3.6, 1)} unit="km/h" /> : null}
              {tss !== null ? <Stat k={`TSS (${a.tss_method})`} v={fmtNum(tss)} /> : null}
              {intensityFactor ? <Stat k="IF" v={fmtNum(intensityFactor, 2)} /> : null}
              {a.avg_hr ? <Stat k="Average HR" v={fmtNum(num(a.avg_hr))} unit="bpm" /> : null}
              {a.max_hr ? <Stat k="Max HR" v={fmtNum(num(a.max_hr))} unit="bpm" /> : null}
              {a.elevation_gain_m ? <Stat k="Climb" v={fmtNum(num(a.elevation_gain_m))} unit="m" /> : null}
              {a.calories ? <Stat k="Calories" v={fmtNum(num(a.calories))} unit="kcal" /> : null}
              {kj ? <Stat k="Work" v={fmtNum(kj)} unit="kJ" /> : null}
              {power ? <Stat k="Average power" v={fmtNum(power)} unit="W" /> : null}
              {isRun && a.cadence ? <Stat k="Cadence" v={fmtNum(num(a.cadence))} unit="spm" /> : null}
            </div>

            {loadPanel}

            {planned ? <PlannedVsCompleted p={planned} a={a} /> : null}

            {split.easy + split.threshold + split.hard > 0 ? (
              <div style={{ marginTop: 18 }}>
                <h3>Intensity</h3>
                <Ribbon split={split} tall label />
              </div>
            ) : null}

            {stream ? (
              <div className="table-wrap" style={{ marginTop: 18 }}>
                <table>
                  <thead>
                    <tr><th></th><th>Min</th><th>Average</th><th>Max</th></tr>
                  </thead>
                  <tbody>
                    <tr><td>Heart rate</td><td>{fmtNum(stream.hrMin)}</td><td>{fmtNum(num(a.avg_hr))}</td><td>{fmtNum(stream.hrMax ?? num(a.max_hr))}</td></tr>
                    {isRun ? (
                      <tr><td>Pace (/km)</td><td>{"-"}</td><td>{fmtPace(num(a.avg_speed_mps))}</td><td>{fmtPace(stream.speedMax)}</td></tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            ) : null}
          </section>

          {strength}
          {analysis}

          {fam === "strength" && !stream ? null : <h2>Analyze</h2>}
          {fam === "strength" && !stream ? null : stream ? (
            <section className="panel">
              {isRun ? (
                <SeriesPanel
                  title="Pace (min/km), 15-second average"
                  x={stream.minutes}
                  y={stream.speed.map((v) => (v && v > 1.5 ? 1000 / v : null))}
                  color="var(--run)"
                  invert
                  format={(v) => fmtPace(1000 / v)}
                />
              ) : (
                <SeriesPanel title="Speed (km/h)" x={stream.minutes} y={stream.speed.map((v) => (v === null ? null : v * 3.6))} color={`var(--${fam})`} format={(v) => v.toFixed(0)} />
              )}
              <SeriesPanel title="Heart rate (bpm), shaded by your easy, threshold and hard bands" x={stream.minutes} y={stream.hr} color="var(--hard)" format={(v) => v.toFixed(0)} bands={hrBandsChart} />
              <SeriesPanel title="Elevation (m)" x={stream.minutes} y={stream.altitude} color="var(--other)" height={90} format={(v) => v.toFixed(0)} />
            </section>
          ) : (
            <p className="notice">
              {a.fit_path ? "The original file could not be read." : "No original file for this workout yet. Run the backfill without --no-files to load it."}
            </p>
          )}

          {laps.length ? (
            <>
              <h2>Laps</h2>
              <div className="panel table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Lap</th><th>Time</th><th>Distance</th>{isRun ? <th>Pace</th> : <th>Speed</th>}<th>Avg HR</th><th>Max HR</th><th>Band</th><th>Lactate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {laps.map((l) => {
                      const hr = num(l.avg_hr);
                      const band = hr === null ? "" : hr < bands.lt1 ? "easy" : hr <= bands.lthr ? "threshold" : "hard";
                      return (
                        <tr key={l.lap_index}>
                          <td>{l.lap_index + 1}</td>
                          <td>{fmtDuration(num(l.duration_s))}</td>
                          <td>{fmtKm(num(l.distance_m), 2)}</td>
                          <td>{isRun ? fmtPace(num(l.avg_speed_mps)) : l.avg_speed_mps ? `${(Number(l.avg_speed_mps) * 3.6).toFixed(1)}` : ""}</td>
                          <td>{fmtNum(hr)}</td>
                          <td>{fmtNum(num(l.max_hr))}</td>
                          <td>{band ? <span className="legend"><span><i style={{ background: `var(--${band})` }} />{band}</span></span> : ""}</td>
                          <td>{lactate.has(l.lap_index) ? lactate.get(l.lap_index)!.toFixed(1) : ""}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          ) : null}
        </div>

        <aside>
          <form action={action} className="panel">
            <input type="hidden" name="activity_id" value={a.id} />
            <h3>How it went</h3>
            {saved ? <p className="saved" role="status">Saved</p> : null}

            <fieldset className="field" style={{ border: 0, padding: 0, margin: "0 0 14px" }}>
              <legend className="small muted" style={{ marginBottom: 6 }}>How did you feel?</legend>
              <div className="rating">
                {FEEL.map((label, i) => (
                  <label key={label} title={label}>
                    <input type="radio" name="feel" value={i + 1} defaultChecked={log?.feel === i + 1} />
                    <span>{i + 1}</span>
                  </label>
                ))}
              </div>
              <div className="scale-ends" style={{ marginTop: 4 }}><span>Very weak</span><span>Very strong</span></div>
            </fieldset>

            <fieldset className="field" style={{ border: 0, padding: 0, margin: "0 0 14px" }}>
              <legend className="small muted" style={{ marginBottom: 6 }}>Effort (RPE)</legend>
              <div className="rating">
                {Array.from({ length: 10 }, (_, i) => (
                  <label key={i}>
                    <input type="radio" name="rpe" value={i + 1} defaultChecked={log?.rpe === i + 1} />
                    <span>{i + 1}</span>
                  </label>
                ))}
              </div>
              <div className="scale-ends" style={{ marginTop: 4, maxWidth: "none" }}><span>Very easy</span><span>Maximal</span></div>
            </fieldset>

            <div className="field">
              <label htmlFor="comments">Comments</label>
              <textarea id="comments" name="comments" defaultValue={log?.comments ?? ""} />
            </div>
            <div className="field">
              <label htmlFor="private_notes">Private notes</label>
              <textarea id="private_notes" name="private_notes" defaultValue={log?.private_notes ?? ""} />
            </div>
            <div className="field">
              <label htmlFor="tags">Tags, separated by commas</label>
              <input id="tags" name="tags" defaultValue={(log?.tags ?? []).join(", ")} placeholder="threshold, track" />
            </div>
            {isRun ? (
              <div className="field">
                <label htmlFor="shoe_id">Shoes</label>
                <select id="shoe_id" name="shoe_id" defaultValue={log?.shoe_id ?? ""}>
                  <option value="">None</option>
                  {shoes.filter((s) => !s.retired || s.id === log?.shoe_id).map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
                {shoes.length === 0 ? <p className="small muted" style={{ marginTop: 4 }}>Add shoes in <Link href="/settings">Settings</Link>.</p> : null}
              </div>
            ) : null}

            {laps.length && isRun ? (
              <details className="field" open={lactate.size > 0}>
                <summary style={{ cursor: "pointer", marginBottom: 8 }}>Lactate per lap (mmol/L)</summary>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(86px, 1fr))", gap: 8 }}>
                  {laps.slice(0, 40).map((l) => (
                    <div key={l.lap_index}>
                      <label htmlFor={`lactate_${l.lap_index}`}>Lap {l.lap_index + 1}</label>
                      <input
                        id={`lactate_${l.lap_index}`}
                        name={`lactate_${l.lap_index}`}
                        inputMode="decimal"
                        defaultValue={lactate.has(l.lap_index) ? String(lactate.get(l.lap_index)) : ""}
                      />
                      <input type="hidden" name={`lap_pace_${l.lap_index}`} value={l.avg_speed_mps ? Math.round(1000 / Number(l.avg_speed_mps)) : ""} />
                      <input type="hidden" name={`lap_hr_${l.lap_index}`} value={l.avg_hr ?? ""} />
                    </div>
                  ))}
                </div>
              </details>
            ) : null}

            <button type="submit">Save</button>
          </form>
        </aside>
      </div>
    </main>
  );
}

function Stat({ k, v, unit }: { k: string; v: string; unit?: string }) {
  if (!v) return null;
  return (
    <div className="stat">
      <div className="k">{k}</div>
      <div className="v">
        {v}
        {unit ? <small>{unit}</small> : null}
      </div>
    </div>
  );
}

function PlannedVsCompleted({ p, a }: { p: { s: SessionRow; z: PlanZones; match: Match }; a: Activity }) {
  const w = sessionWorkout(p.s);
  const pct = (done: number | null, plan: number | null) => (done !== null && plan ? `${Math.round((done / plan) * 100)}%` : "–");
  return (
    <div style={{ marginTop: 18 }}>
      <div className="chart-head">
        <h3>Planned against completed</h3>
        <span className={`c-tag c-${p.match.compliance}`}>{COMPLIANCE_LABEL[p.match.compliance]}</span>
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th></th><th>Planned</th><th>Completed</th><th>Of plan</th></tr></thead>
          <tbody>
            <tr><td>Duration</td><td>{fmtDuration(p.s.planned_duration_s)}</td><td>{fmtDuration(num(a.duration_s))}</td><td>{pct(num(a.duration_s), p.s.planned_duration_s)}</td></tr>
            {p.s.planned_distance_m ? <tr><td>Distance</td><td>{fmtKm(p.s.planned_distance_m)}</td><td>{fmtKm(num(a.distance_m))}</td><td>{pct(num(a.distance_m), p.s.planned_distance_m)}</td></tr> : null}
            {p.s.planned_tss ? <tr><td>TSS</td><td>{fmtNum(p.s.planned_tss)}</td><td>{fmtNum(num(a.tss))}</td><td>{pct(num(a.tss), p.s.planned_tss)}</td></tr> : null}
          </tbody>
        </table>
      </div>
      <p className="small" style={{ margin: "10px 0 4px" }}><strong>{p.s.title}</strong>{p.s.reason && p.s.rule !== "kept" ? <span className="muted"> · Changed that morning: {p.s.reason}</span> : null}</p>
      {w ? <WorkoutSteps w={w} z={p.z} compact /> : null}
    </div>
  );
}
