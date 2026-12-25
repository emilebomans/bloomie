// Metrics → Performance: are the easy runs easy, and can the heart rate be trusted?
import Link from "next/link";
import { paceStr, VERDICT_LABEL, type EasyAudit } from "@/engine/analysis/easy-audit.ts";
import { fmtDayShort } from "@/engine/shared/format.ts";

const SENSOR = { strap: "Strap", wrist: "Wrist", unknown: "–" } as const;

export function EasyAuditPanel({ a }: { a: EasyAudit }) {
  const checked = a.runs.filter((r) => r.lockShare !== null).length;
  return (
    <>
      <h2 id="easy-runs">Are your easy runs easy?</h2>
      <section className="panel">
        <h3>{a.headline}</h3>
        <p style={{ marginTop: 0 }}>{a.detail}</p>
        <p><strong>{a.action}</strong></p>
        {a.runs.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Run</th><th>Time</th><th>Pace</th><th>Heart rate</th><th>Sensor</th><th>Verdict</th></tr></thead>
              <tbody>
                {a.runs.map((r) => (
                  <tr key={r.id}>
                    <td><Link href={`/activity/${r.id}`}>{fmtDayShort(r.date)}</Link></td>
                    <td>{Math.round(r.minutes)} min</td>
                    <td>{r.speedMps ? paceStr(1000 / r.speedMps) : "–"}</td>
                    <td>{r.hr}</td>
                    <td>{SENSOR[r.sensor]}</td>
                    <td className={r.verdict === "too_hard" ? "warn" : undefined}>{VERDICT_LABEL[r.verdict]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        <p className="small muted" style={{ marginBottom: 0 }}>
          Steady runs of 15 minutes or more in the last 90 days; workouts and races are left out. Pace is adjusted for hills. The file was checked for a stuck heart rate in {checked} of {a.runs.length}; the nightly job does the rest. Type &quot;strap&quot; or &quot;wrist&quot; in a session&apos;s debrief to set the sensor yourself.
        </p>
      </section>
    </>
  );
}
