"use client";
// The latest session on Overview: what it was, how it compares, one question.
// You type an answer, see how it was understood, and save it.
import Link from "next/link";
import { useActionState } from "react";
import { readDebrief, saveDebrief, type DebriefState } from "@/app/debrief/actions.ts";
import type { Debrief } from "@/lib/data/debrief.ts";
import { partLabel } from "@/engine/plan/adapt.ts";

const FEEL = ["very weak", "weak", "normal", "strong", "very strong"];
const START: DebriefState = { answer: null, text: "", error: null };

export function DebriefCard({ d }: { d: Debrief }) {
  const [state, read, reading] = useActionState(readDebrief, START);
  const a = state.answer;
  const got = a
    ? [a.feel ? `felt ${FEEL[a.feel - 1]}` : null, a.sore ? `sore ${partLabel(a.sore)} (${a.sore.severity} of 5)` : null, a.ill ? "ill" : null, a.sensor ? (a.sensor === "strap" ? "chest strap" : "wrist sensor") : null].filter(Boolean)
    : [];
  return (
    <section className="panel" aria-label="Latest session" style={{ marginBottom: 16 }}>
      <h3><Link href={`/activity/${d.id}`}>{d.title}</Link></h3>
      {d.summary ? <p style={{ marginTop: 0 }}>{d.summary}</p> : null}
      {d.comparison ? <p className="small muted">{d.comparison}</p> : null}
      {!a ? (
        <form action={read}>
          <label htmlFor="debrief" style={{ display: "block", marginBottom: 6 }}><strong>{d.question}</strong></label>
          <div className="row" style={{ gap: 8 }}>
            <input id="debrief" name="text" maxLength={600} defaultValue={state.text} placeholder="6, legs heavy, left calf a bit tight" style={{ flex: "1 1 220px" }} autoComplete="off" />
            <button type="submit" disabled={reading}>{reading ? "Reading…" : "Next"}</button>
          </div>
          {state.error ? <p className="small warn" role="alert">{state.error}</p> : null}
        </form>
      ) : (
        <form action={saveDebrief}>
          <input type="hidden" name="activity_id" value={d.id} />
          <input type="hidden" name="text" value={state.text} />
          <input type="hidden" name="answer" value={JSON.stringify(a)} />
          {state.error ? <p className="small warn" role="alert">{state.error}</p> : null}
          <p className="small" style={{ margin: "0 0 8px" }}>“{state.text}”{got.length ? <> → {got.join(", ")}</> : null}</p>
          <div className="row" style={{ gap: 8 }}>
            <label className="small">Effort (1 to 10) <input name="rpe" type="number" min={1} max={10} defaultValue={a.rpe ?? ""} required style={{ width: 70 }} /></label>
            <button type="submit">Save</button>
            <Link href={`/activity/${d.id}`} className="small">Change more</Link>
          </div>
          {a.ill || (a.sore && a.sore.severity >= 3) ? <p className="small muted">Saving this can ease the next days in your plan. You can undo it.</p> : null}
        </form>
      )}
    </section>
  );
}
