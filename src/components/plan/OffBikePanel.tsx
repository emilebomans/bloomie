// Off the bike: each brick run against fresh runs at the same heart rate.
import Link from "next/link";
import type { Brick } from "@/engine/analysis/bricks.ts";
import { fmtDayShort } from "@/engine/shared/format.ts";

const pace = (s: number | null) => (s ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}` : "–");

export function OffBikePanel({ bricks, cost }: { bricks: Brick[]; cost: number | null }) {
  return (
    <section className="panel" aria-label="Running off the bike" style={{ marginBottom: 16 }}>
      <div className="chart-head">
        <h3>Running off the bike</h3>
        <span className="small muted">{cost !== null ? `About ${Math.round(cost * 100)}% slower than fresh at the same HR` : bricks.length ? "Needs 2 bricks with a fresh run to compare" : "No bricks yet"}</span>
      </div>
      {bricks.length ? (
        <table className="small" style={{ marginTop: 8 }}>
          <thead><tr><th>Date</th><th>Gap</th><th>Run</th><th>Pace</th><th>HR</th><th>Fresh pace at that HR</th><th>Cost</th></tr></thead>
          <tbody>
            {[...bricks].reverse().map((b) => (
              <tr key={b.runId}>
                <td><Link href={`/activity/${b.runId}`}>{fmtDayShort(b.date)}</Link></td>
                <td>{b.gapMin} min</td>
                <td>{b.runMin} min</td>
                <td>{pace(b.runPaceS)}/km</td>
                <td>{b.runHr ?? "–"}</td>
                <td>{pace(b.freshPaceS)}/km</td>
                <td>{b.costPct !== null ? `${b.costPct > 0 ? "+" : ""}${b.costPct.toFixed(1)}%` : "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      <p className="small muted" style={{ marginBottom: 0 }}>A brick is a ride and a run within 15 min of each other. Cost compares speed per heartbeat with your fresh runs of 15 min or more within 90 days, at an average HR within 8 bpm. Race predictions use it once there are 2.</p>
    </section>
  );
}
