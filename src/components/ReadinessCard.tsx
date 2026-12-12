// Today's readiness: the score and its parts, the overnight numbers, the
// 20-second check-in, and "Not feeling 100%".
import Link from "next/link";
import type { AthleteState } from "@/engine/state/state.ts";
import { BODY_PARTS, NOT_FEELING_LABEL, type BodySpot } from "@/engine/plan/adapt.ts";
import { notFeeling100, saveCheckin } from "@/app/checkin/actions.ts";
import { TIME_ZONE } from "@/lib/env.ts";

const SCALES = [
  { name: "sleepQuality", field: "sleep_quality", label: "Sleep quality", low: "Very poor", high: "Excellent" },
  { name: "fatigue", field: "fatigue", label: "Energy", low: "Fresh", high: "Exhausted" },
  { name: "soreness", field: "soreness", label: "Soreness", low: "None", high: "Very sore" },
  { name: "stress", field: "stress", label: "Stress", low: "Calm", high: "Very stressed" },
  { name: "mood", field: "mood", label: "Overall feeling", low: "Very bad", high: "Very good" },
] as const;

export function ReadinessCard({ state, today }: { state: AthleteState; today: string }) {
  const s = state.score;
  const r = state.readiness;
  const c = state.checkin;
  const checkedIn = !!c?.at;
  const spots = new Map((c?.bodyMap ?? []).map((b: BodySpot) => [b.part, b]));
  return (
    <section className={`panel readiness r-${s.color}`} aria-label="Readiness">
      <div className="readiness-head">
        <div className="readiness-score" aria-label={`Readiness ${s.score} of 100, ${s.color}`}>
          <span className="n">{s.score}</span>
          <span className="small muted">/100</span>
        </div>
        <div>
          <h3 style={{ margin: 0 }}>Readiness</h3>
          <p className="small" style={{ margin: "2px 0 0" }}>{s.summary}</p>
        </div>
      </div>
      {s.parts.length ? (
        <ul className="parts small">
          {s.parts.map((p) => (
            <li key={p.key}>
              <strong>{p.label}</strong> {p.detail}
              {p.points ? <span className="muted"> ({p.points})</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
      <p className="small muted" style={{ margin: "8px 0 0" }}>
        HRV {r.hrv.value ?? "–"} ms{r.hrv.bandLow !== null ? ` (normal ${r.hrv.bandLow} to ${r.hrv.bandHigh})` : ""} · resting HR {r.restingHr.value ?? "–"}
        {r.restingHr.delta !== null ? ` (${r.restingHr.delta > 0 ? "+" : ""}${r.restingHr.delta})` : ""} · sleep {r.sleepH !== null ? `${Math.floor(r.sleepH)} h ${String(Math.round((r.sleepH % 1) * 60)).padStart(2, "0")}` : "–"}
        {checkedIn ? ` · checked in ${new Date(c.at as string).toLocaleTimeString("en-GB", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit" })}` : ""}
      </p>

      <details className="checkin" open={!checkedIn}>
        <summary>{checkedIn ? "Change this morning's check-in" : "Morning check-in (20 seconds)"}</summary>
        <form action={saveCheckin}>
          <div className="checkin-grid">
            {SCALES.map((q) => (
              <fieldset key={q.name} className="field">
                <legend className="small muted">{q.label}</legend>
                <div className="rating">
                  {[1, 2, 3, 4, 5].map((v) => (
                    <label key={v}>
                      <input type="radio" name={q.field} value={v} defaultChecked={(c?.[q.name] ?? null) === v} />
                      <span>{v}</span>
                    </label>
                  ))}
                </div>
                <div className="scale-ends"><span>{q.low}</span><span>{q.high}</span></div>
              </fieldset>
            ))}
          </div>
          <details className="bodymap" open={spots.size > 0}>
            <summary className="small">Anything sore? Tap where</summary>
            <p className="small muted" style={{ margin: "4px 0 8px" }}>3 or more on the legs or lower back means no running for the next 3 days (2 if it&apos;s getting better), with cross-training instead.</p>
            <div className="spots">
              {BODY_PARTS.map((b) => {
                const cur = spots.get(b.key);
                return (
                  <div key={b.key} className="spot">
                    <span className="small">{b.label}</span>
                    <select name={`sev_${b.key}`} defaultValue={cur ? String(cur.severity) : ""} aria-label={`${b.label}: how sore`}>
                      <option value="">–</option>
                      {[1, 2, 3, 4, 5].map((v) => <option key={v} value={v}>{v}/5</option>)}
                    </select>
                    <select name={`side_${b.key}`} defaultValue={cur?.side ?? "both"} aria-label={`${b.label}: side`}>
                      <option value="both">Both</option>
                      <option value="left">Left</option>
                      <option value="right">Right</option>
                    </select>
                    <select name={`trend_${b.key}`} defaultValue={cur?.trend ?? "same"} aria-label={`${b.label}: since yesterday`}>
                      <option value="same">Same</option>
                      <option value="better">Better</option>
                      <option value="worse">Worse</option>
                    </select>
                  </div>
                );
              })}
            </div>
          </details>
          <div className="row" style={{ marginTop: 10 }}>
            <button type="submit">{checkedIn ? "Update" : "Check in"}</button>
            <span className="small muted">Skip anything you like. <Link href={`/metrics/${today}`}>Full log</Link></span>
          </div>
        </form>
      </details>

      <details className="checkin">
        <summary>Not feeling 100%?</summary>
        <form action={notFeeling100} className="notfeeling">
          <fieldset className="field">
            <legend className="small muted">What&apos;s up</legend>
            <div className="chips">
              {(Object.keys(NOT_FEELING_LABEL) as (keyof typeof NOT_FEELING_LABEL)[]).map((k, i) => (
                <label key={k}>
                  <input type="radio" name="kind" value={k} defaultChecked={i === 0} required />
                  <span>{NOT_FEELING_LABEL[k]}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="row" style={{ gap: 8, marginTop: 8 }}>
            <label className="small">For <input type="number" name="days" min={1} max={14} defaultValue={3} style={{ width: 56 }} /> days</label>
            <label className="small">Where (if sore)
              <select name="part" defaultValue="">
                <option value="">–</option>
                {BODY_PARTS.map((b) => <option key={b.key} value={b.key}>{b.label}</option>)}
              </select>
            </label>
            <select name="side" defaultValue="both" aria-label="Side">
              <option value="both">Both</option>
              <option value="left">Left</option>
              <option value="right">Right</option>
            </select>
          </div>
          <p className="small muted" style={{ margin: "8px 0" }}>Ill: rest, then 3 easier days. Sore: no running, cross-training instead. Tired: no quality, long runs shorter. No time: one key session a week, the rest short. Every change shows on the day, and Undo puts it back.</p>
          <button type="submit">Ease my plan</button>
        </form>
      </details>
    </section>
  );
}
