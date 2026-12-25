// Sprint 17: form on the activity page. Running dynamics, cycling cadence,
// power and pedal balance, swim SWOLF; how form drifted from the first third
// to the last; lap by lap.
import type { DynamicsRow } from "@/engine/analysis/dynamics.ts";
import { fmtDuration, fmtPace } from "@/engine/shared/format.ts";
import type { SportFamily } from "@/engine/shared/sports.ts";

const TE_LABEL: Record<string, string> = {
  RECOVERY: "Recovery",
  AEROBIC_BASE: "Aerobic base",
  TEMPO: "Tempo",
  LACTATE_THRESHOLD: "Threshold",
  VO2MAX: "VO2max",
  ANAEROBIC_CAPACITY: "Anaerobic",
  SPRINT: "Sprint",
};

const Stat = ({ k, v, unit, d }: { k: string; v: string | null; unit?: string; d?: string }) =>
  v === null ? null : (
    <div className="stat">
      <div className="k">{k}</div>
      <div className="v">{v}{unit ? <small>{unit}</small> : null}</div>
      {d ? <div className="small muted">{d}</div> : null}
    </div>
  );
const f = (v: number | null, digits = 0) => (v === null || v === undefined ? null : v.toFixed(digits));
const signed = (v: number | null) => (v === null ? "–" : `${v > 0 ? "+" : ""}${v.toFixed(1)}%`);

export function FormPanel({ d, fam }: { d: DynamicsRow; fam: SportFamily }) {
  const run = fam === "run";
  const bike = fam === "bike";
  const swim = fam === "swim";
  const balance = d.gct_balance_pct !== null ? `${d.gct_balance_pct.toFixed(1)} / ${(100 - d.gct_balance_pct).toFixed(1)}` : null;
  const pedal = d.lr_balance_pct !== null ? `${(100 - d.lr_balance_pct).toFixed(0)} / ${d.lr_balance_pct.toFixed(0)}` : null;
  const tiles = [
    run ? <Stat key="cad" k="Cadence" v={f(d.cadence_spm)} unit="spm" /> : null,
    run ? <Stat key="gct" k="Ground contact" v={f(d.gct_ms)} unit="ms" d={balance ? `Left / right ${balance}` : undefined} /> : null,
    run ? <Stat key="vo" k="Vertical oscillation" v={f(d.vo_cm, 1)} unit="cm" /> : null,
    run ? <Stat key="vr" k="Vertical ratio" v={f(d.vratio_pct, 1)} unit="%" d="Lower is more economical" /> : null,
    run ? <Stat key="stride" k="Stride" v={f(d.stride_m, 2)} unit="m" /> : null,
    bike ? <Stat key="rpm" k="Cadence" v={f(d.bike_cadence_rpm)} unit="rpm" /> : null,
    run || bike ? <Stat key="pw" k="Power" v={f(d.power_w)} unit="W" d={d.np_w ? `Normalized ${Math.round(d.np_w)} W` : undefined} /> : null,
    bike ? <Stat key="lr" k="Pedal balance" v={pedal} d="Left / right" /> : null,
    swim ? <Stat key="swolf" k="SWOLF" v={f(d.swolf)} d="Strokes plus seconds a length; lower is better" /> : null,
    swim ? <Stat key="spl" k="Strokes a length" v={f(d.strokes_per_len, 1)} /> : null,
    swim ? <Stat key="pool" k="Pool" v={f(d.pool_m)} unit="m" d={d.lengths ? `${d.lengths} lengths` : undefined} /> : null,
    <Stat key="te" k="Training effect" v={d.te_aerobic !== null ? `${d.te_aerobic.toFixed(1)}${d.te_anaerobic ? ` / ${d.te_anaerobic.toFixed(1)}` : ""}` : null} d={[d.te_label ? TE_LABEL[d.te_label] ?? d.te_label : null, "aerobic / anaerobic, Garmin"].filter(Boolean).join(", ")} />,
    <Stat key="resp" k="Breathing" v={f(d.resp_avg)} unit="/min" />,
    <Stat key="temp" k="Temperature" v={f(d.temp_avg_c)} unit="°C" />,
  ].filter(Boolean);
  if (!tiles.length && !d.drift && !d.laps) return null;
  const dr = d.drift;
  const lapRows = (d.laps ?? []).filter((l) => (l.durationS ?? 0) >= 30);

  return (
    <>
      <h2>Form</h2>
      <section className="panel">
        {tiles.length ? <div className="tiles">{tiles}</div> : null}

        {dr ? (
          <>
            <h3 style={{ marginTop: 18 }}>First third against last third</h3>
            <p className="small muted" style={{ marginTop: 0 }}>
              {fmtDuration(dr.thirdS)} of moving time in each.{" "}
              {dr.fatigue ? <strong className="warn">Ground contact rose {dr.pct.gct}% while pace held or slowed: a sign of tiring form.</strong> : "Form held up."}
            </p>
            <div className="table-wrap">
              <table>
                <thead><tr><th style={{ textAlign: "left" }}></th><th>Pace</th><th>HR</th><th>Cadence</th><th>Ground contact</th><th>Vert. osc.</th><th>Power</th></tr></thead>
                <tbody>
                  <tr><td style={{ textAlign: "left" }}>First third</td><td>{fmtPace(dr.first.speed)}</td><td>{f(dr.first.hr) ?? ""}</td><td>{f(dr.first.cadence) ?? ""}</td><td>{f(dr.first.gct) ?? ""}</td><td>{f(dr.first.vo, 1) ?? ""}</td><td>{f(dr.first.power) ?? ""}</td></tr>
                  <tr><td style={{ textAlign: "left" }}>Last third</td><td>{fmtPace(dr.last.speed)}</td><td>{f(dr.last.hr) ?? ""}</td><td>{f(dr.last.cadence) ?? ""}</td><td>{f(dr.last.gct) ?? ""}</td><td>{f(dr.last.vo, 1) ?? ""}</td><td>{f(dr.last.power) ?? ""}</td></tr>
                  <tr className="muted"><td style={{ textAlign: "left" }}>Change</td><td>{signed(dr.pct.speed)}</td><td></td><td>{signed(dr.pct.cadence)}</td><td>{signed(dr.pct.gct)}</td><td>{signed(dr.pct.vo)}</td><td>{signed(dr.pct.power)}</td></tr>
                </tbody>
              </table>
            </div>
          </>
        ) : null}

        {lapRows.length > 1 ? (
          <details style={{ marginTop: 12 }}>
            <summary>Form lap by lap</summary>
            <div className="table-wrap" style={{ marginTop: 8 }}>
              <table>
                <thead><tr><th>Lap</th><th>Time</th><th>Pace</th><th>Cadence</th><th>Ground contact</th><th>Vert. osc.</th><th>Stride</th><th>Power</th></tr></thead>
                <tbody>
                  {lapRows.map((l) => (
                    <tr key={l.lap}>
                      <td>{l.lap + 1}</td><td>{fmtDuration(l.durationS)}</td><td>{run ? fmtPace(l.speedMps) : l.speedMps ? `${(l.speedMps * 3.6).toFixed(1)} km/h` : ""}</td>
                      <td>{f(l.cadenceSpm) ?? ""}</td><td>{f(l.gctMs) ?? ""}</td><td>{f(l.voCm, 1) ?? ""}</td><td>{f(l.strideM, 2) ?? ""}</td><td>{f(l.powerW) ?? ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        ) : null}
        <p className="small muted" style={{ margin: "12px 0 0" }}>
          {d.source === "fit" ? "From the watch's file." : "Garmin's averages for the session. Lap-by-lap form and drift need the original file (npm run dynamics after the .FIT backfill)."}
        </p>
      </section>
    </>
  );
}
