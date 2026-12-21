import { respond } from "@/app/plan/insights/actions.ts";
import { addDays, daysBetween } from "@/engine/metrics/dates.ts";
import { fmtDayShort } from "@/engine/shared/format.ts";
import { SOURCES, sourceUrl } from "@/engine/insights/sources.ts";
import { areaLabel } from "@/engine/insights/types.ts";
import { fmtChange, fmtMeasure } from "@/engine/insights/format.ts";
import { OUTCOME_AFTER_DAYS, type Card, type Outcome } from "@/engine/insights/engine.ts";
import { MiniChart } from "./MiniChart.tsx";
import { createGoal } from "@/app/plan/actions.ts";
import { GOAL_DEFAULTS } from "@/engine/plan/goals.ts";
import { fmtMeasure as fmtM } from "@/engine/insights/format.ts";

export const SEVERITY = { 3: "Urgent", 2: "Gap", 1: "Watch" } as const;
const RESPONSE_LABEL = { will_do: "Will do", not_now: "Not now", not_relevant: "Not relevant", did_it: "Did it" } as const;

export function duration(since: string, today: string): string {
  const d = daysBetween(since, today);
  if (d >= 42) return "for 6 weeks or more";
  if (d >= 14) return `for ${Math.floor(d / 7)} weeks`;
  if (d >= 2) return `for ${d} days`;
  return "";
}

export function OutcomeLine({ o }: { o: Outcome }) {
  const word = o.verdict === "better" ? "improved" : o.verdict === "worse" ? "got worse" : "did not move";
  return (
    <p className={`outcome ${o.verdict}`}>
      Since you said “{RESPONSE_LABEL[o.response]}” on {fmtDayShort(o.since)}: {o.label.toLowerCase()} {word}, {fmtMeasure(o.before, o.fmt)} → {fmtMeasure(o.now, o.fmt)} ({fmtChange(o.before, o.now, o.fmt)}).
      {o.gapClosed ? " Gap closed." : ""}
    </p>
  );
}

export function InsightCard({ card, today, compact, goalKeys }: { card: Card; today: string; compact?: boolean; goalKeys?: Set<string> }) {
  const goalDef = GOAL_DEFAULTS[card.key];
  const anchor = card.key.replace(".", "-");
  const r = card.latest;
  const forHow = duration(card.since, today);
  return (
    <article className={`insight sev${card.severity}`} id={anchor} aria-labelledby={`${anchor}-t`}>
      <div className="insight-meta">
        <span className={`sev-tag sev${card.severity}`}>{SEVERITY[card.severity]}</span>
        <span>{areaLabel(card.area)}</span>
        {card.isNew ? <span className="new-tag">New</span> : forHow ? <span>{forHow}</span> : null}
      </div>
      <h3 id={`${anchor}-t`}>{card.title}</h3>
      <div className={compact ? "" : "insight-body"}>
        <div>
          <p>{card.finding}</p>
          {!compact ? (
            <p className="small muted">
              <strong>Target:</strong> {card.target}.{" "}
              {card.why}
              {card.sources.length ? (
                <>
                  {" "}(
                  {card.sources.map((s, i) => (
                    <span key={s}>
                      {i ? "; " : ""}
                      <a href={sourceUrl(SOURCES[s])} target="_blank" rel="noreferrer">{SOURCES[s].short}</a>
                    </span>
                  ))}
                  )
                </>
              ) : null}
            </p>
          ) : null}
        </div>
        {!compact && card.chart ? <MiniChart chart={card.chart} title={card.title} color={card.severity === 3 ? "var(--hard)" : "var(--fitness)"} /> : null}
      </div>

      <div className="action">
        <div className="k">Try this</div>
        <p>{card.chosenAction}</p>
        {card.chosenBy ? <p className="small muted">Adapted to: {card.chosenBy.toLowerCase()}.</p> : null}
      </div>

      {card.outcome ? <OutcomeLine o={card.outcome} /> : null}
      {r && !card.outcome ? (
        <p className="small muted">
          You said “{RESPONSE_LABEL[r.response]}” on {fmtDayShort(r.responded_on)}
          {r.note ? `: ${r.note}` : ""}.
          {(r.response === "will_do" || r.response === "did_it") && r.metric_value !== null ? ` Bloomie checks whether it moved on ${fmtDayShort(addDays(r.responded_on, OUTCOME_AFTER_DAYS))}.` : ""}
          {card.snoozedUntil ? ` Back on ${fmtDayShort(card.snoozedUntil)}.` : ""}
        </p>
      ) : null}
      {card.putOffCount >= 2 ? <p className="small muted">Put off {card.putOffCount} times in 2 months, so it sits lower in the list.</p> : null}

      {!compact ? (
        <form action={respond} className="respond">
          <input type="hidden" name="key" value={card.key} />
          <input type="hidden" name="severity" value={card.severity} />
          <input type="hidden" name="metric_value" value={card.measure?.value ?? ""} />
          {card.constraints.length ? (
            <fieldset>
              <legend className="small muted">Anything in the way? Bloomie adapts the action.</legend>
              <div className="chips">
                {card.constraints.map((c) => (
                  <label key={c.key}>
                    <input type="checkbox" name="constraints" value={c.key} defaultChecked={card.chosenBy === c.label} />
                    <span>{c.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ) : null}
          <details>
            <summary className="small muted">Add a note</summary>
            <textarea name="note" aria-label="Note" placeholder="For example: can't sleep more on work days" defaultValue="" />
          </details>
          <div className="row" style={{ gap: 6 }}>
            <button type="submit" name="response" value="will_do">Will do</button>
            <button type="submit" name="response" value="did_it" className="quiet">Did it</button>
            <button type="submit" name="response" value="not_now" className="quiet">Not now</button>
            <button type="submit" name="response" value="not_relevant" className="quiet">Not relevant</button>
          </div>
        </form>
      ) : null}
      {!compact && goalDef && goalKeys ? (
        goalKeys.has(card.key) ? (
          <p className="small muted" style={{ marginTop: 8 }}>Tracked as a goal on the <a href="/plan/progress#goals">Plan page</a>.</p>
        ) : (
          <form action={createGoal} style={{ marginTop: 8 }}>
            <input type="hidden" name="measure_key" value={card.key} />
            <input type="hidden" name="back" value="insights" />
            <button type="submit" className="quiet small-btn">Make it a goal: {goalDef.title.toLowerCase()}{card.measure ? ` (now ${fmtM(card.measure.value, card.measure.fmt)})` : ""}</button>
          </form>
        )
      ) : null}
    </article>
  );
}
