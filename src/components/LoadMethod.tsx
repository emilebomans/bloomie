// How a session's load was worked out, and a menu to pick another method.
import Link from "next/link";
import { METHOD_LABEL, type LoadMethod } from "@/engine/load/score.ts";
import type { LoadExplanation } from "@/lib/data/load.ts";
import { FAMILY_LABEL, sportFamily } from "@/engine/shared/sports.ts";
import { fmtPace } from "@/engine/shared/format.ts";
import { setLoadOverride } from "@/app/activity/[id]/actions.ts";

function basis(e: LoadExplanation, sport: string): string {
  const fam = sportFamily(sport);
  const t = e.thresholds;
  switch (e.current.method) {
    case "rTSS":
      return t.run.thresholdSpeedMps ? `pace against your threshold pace of ${fmtPace(t.run.thresholdSpeedMps)}/km` : "pace";
    case "TSS":
      return `normalized power against your FTP of ${t.bike.ftpW} W`;
    case "sTSS":
      return t.swim.cssMps ? `swim pace against your CSS of ${Math.round(100 / t.swim.cssMps)} s/100 m` : "swim pace";
    case "hrTSS": {
      const lthr = fam === "bike" ? t.bike.lthr : fam === "swim" ? t.swim.lthr : t.run.lthr;
      return `heart rate against your ${fam === "bike" || fam === "swim" ? `${FAMILY_LABEL[fam].toLowerCase()} ` : ""}LTHR of ${lthr} bpm`;
    }
    case "sRPE":
      return "minutes × your RPE ÷ 6";
    default:
      return "no data to score it";
  }
}

export function LoadMethodPanel({ id, sport, e }: { id: number; sport: string; e: LoadExplanation }) {
  return (
    <div className="load-method" style={{ marginTop: 14 }}>
      <p className="small" style={{ margin: "0 0 6px" }}>
        <strong>Load: {e.current.tss} from {METHOD_LABEL[e.current.method]}</strong>
        {e.current.intensity !== null ? `, IF ${e.current.intensity.toFixed(2)}` : ""}. Based on {basis(e, sport)}.
        {e.override ? <span className="muted"> You chose this method; automatic would give {e.auto.tss} from {METHOD_LABEL[e.auto.method]}.</span> : null}
      </p>
      <form action={setLoadOverride} className="row" style={{ gap: 6 }}>
        <input type="hidden" name="activity_id" value={id} />
        <label className="small muted" htmlFor="load-method">Method</label>
        <select id="load-method" name="method" defaultValue={e.override ?? "auto"}>
          <option value="auto">Automatic ({METHOD_LABEL[e.auto.method]})</option>
          {e.available.map((m: LoadMethod) => (
            <option key={m} value={m}>{METHOD_LABEL[m]}</option>
          ))}
          <option value="none">{METHOD_LABEL.none}</option>
        </select>
        <button type="submit" className="quiet small-btn">Use</button>
        <Link href="/settings/sports" className="small">Thresholds</Link>
      </form>
    </div>
  );
}
