// Progression levels on Performance: where each zone stands (1–10), what
// moved it last, and the recent changes.
import { PROG_ZONES, ZONE_LABEL, type ProgZone } from "@/engine/plan/levels.ts";
import type { Levels } from "@/engine/plan/progression.ts";
import Link from "next/link";
import { replanNow } from "@/app/plan/compiler-actions.ts";

type Hist = { date: string; zone: ProgZone; from_level: number | null; to_level: number; reason: string; activity_id: number | null }[];

export function LevelsPanel({ levels, history }: { levels: Levels; history: Hist }) {
  return (
    <section className="panel" aria-label="Progression levels" style={{ marginBottom: 16 }}>
      <div className="chart-head">
        <h3>Progression levels</h3>
        <span className="small muted">1 to 10; they move after each graded key session</span>
      </div>
      <div className="grid-2" style={{ marginTop: 10 }}>
        {PROG_ZONES.map((z) => {
          const l = levels[z];
          return (
            <div key={z}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                <strong>{ZONE_LABEL[z]}</strong>
                <span style={{ fontSize: 22, fontWeight: 600 }}>{l.level.toFixed(1)}</span>
              </div>
              <div className="level-bar" role="img" aria-label={`${ZONE_LABEL[z]} level ${l.level.toFixed(1)} of 10`}><i style={{ width: `${l.level * 10}%` }} /></div>
              <p className="small muted" style={{ margin: "6px 0 0" }}>{l.reason}{l.lastSessionOn ? ` · last session ${l.lastSessionOn}` : ""}</p>
            </div>
          );
        })}
      </div>
      {history.some((h) => h.from_level !== null) ? (
        <details style={{ marginTop: 10 }}>
          <summary className="small" style={{ cursor: "pointer" }}>What moved them</summary>
          <table className="small" style={{ marginTop: 6 }}>
            <tbody>
              {history.filter((h) => h.from_level !== null).slice(0, 15).map((h, i) => (
                <tr key={i}>
                  <td className="muted" style={{ whiteSpace: "nowrap" }}>{h.date}</td>
                  <td>{ZONE_LABEL[h.zone]}</td>
                  <td style={{ whiteSpace: "nowrap" }}>{h.from_level!.toFixed(1)} → {h.to_level.toFixed(1)}</td>
                  <td>{h.activity_id ? <Link href={`/activity/${h.activity_id}`}>{h.reason}</Link> : h.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      ) : null}
      <form action={replanNow} style={{ marginTop: 10 }}>
        <button type="submit" className="quiet small-btn">Re-plan next week now</button>
        <span className="small muted"> Sessions are set to your levels, blocks and the rules; it runs on its own every Sunday.</span>
      </form>
    </section>
  );
}
