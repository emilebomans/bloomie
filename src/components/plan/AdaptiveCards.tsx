// Sprint 12 cards: three versions of today's key session, the Sunday re-plan
// with its diff, and suggested zones.
import Link from "next/link";
import { VARIANT_LABEL, type Variant } from "@/engine/plan/variants.ts";
import type { ZoneSuggestion } from "@/engine/plan/zone-suggest.ts";
import { chooseVariant, acceptZones, dismissZones } from "@/app/plan/compiler-actions.ts";
import { undoChange } from "@/app/plan/actions.ts";

export function VariantPicker({ sessionId, current, chosen, variants }: { sessionId: number; current: string; chosen: string | null; variants: Variant[] }) {
  if (variants.length < 2) return null;
  return (
    <div className="variants" aria-label="Versions of this session">
      <p className="small muted" style={{ margin: "10px 0 6px" }}>Three ways to do it today{chosen ? `: you chose ${chosen}` : ""}.</p>
      <div className="variant-grid">
        {variants.map((v) => {
          const active = v.workout.name === current;
          return (
            <form key={v.kind} action={chooseVariant} className={`variant${active ? " active" : ""}${v.advised ? "" : " not-advised"}`}>
              <input type="hidden" name="id" value={sessionId} />
              <input type="hidden" name="variant" value={v.kind} />
              <div className="small" style={{ fontWeight: 600 }}>{VARIANT_LABEL[v.kind]}{v.level ? <span className="muted"> · level {v.level.toFixed(1)}</span> : null}</div>
              <div>{v.workout.name}</div>
              <div className="small muted">{v.minutes} min, {v.tss} TSS</div>
              <p className="small muted" style={{ margin: "6px 0" }}>{v.reason}</p>
              {active ? <span className="small">Planned</span> : <button type="submit" className="quiet small-btn">Use this</button>}
            </form>
          );
        })}
      </div>
    </div>
  );
}

export function ReplanCard({ r }: { r: { week_start: string; version_id: number | null; lines: string[]; problems: string[] } }) {
  return (
    <section className="panel" aria-label="Next week's plan" style={{ marginBottom: 16 }}>
      <div className="chart-head">
        <h3>Week of {new Date(`${r.week_start}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}: {r.lines.length ? `${r.lines.length} change${r.lines.length === 1 ? "" : "s"}, here's why` : "no changes needed"}</h3>
        {r.version_id && r.lines.length ? (
          <form action={undoChange}>
            <input type="hidden" name="version" value={r.version_id} />
            <input type="hidden" name="back" value="/" />
            <button type="submit" className="quiet small-btn">Undo all</button>
          </form>
        ) : null}
      </div>
      {r.lines.length ? (
        <ul className="small" style={{ margin: "6px 0 0", paddingLeft: 18 }}>
          {r.lines.map((l) => <li key={l}>{l}</li>)}
        </ul>
      ) : (
        <p className="small muted" style={{ margin: "6px 0 0" }}>The week already matches your levels, blocks and the rules.</p>
      )}
      {r.problems.length ? <p className="small muted">{r.problems.join(" ")}</p> : null}
      <p className="small muted" style={{ marginBottom: 0 }}><Link href="/calendar">See it in the calendar</Link></p>
    </section>
  );
}

export function ZoneCard({ s, current }: { s: ZoneSuggestion; current: { lthr: number } }) {
  return (
    <section className="panel" aria-label="Suggested zones" style={{ marginBottom: 16 }}>
      <h3>Your threshold estimate has held for {s.heldDays} days</h3>
      <p className="small" style={{ margin: "6px 0" }}>Suggested: {s.changes.join(", ")}.</p>
      <p className="small muted" style={{ margin: "0 0 8px" }}>
        From your hardest 3–15 min efforts of the last 16 weeks. With few hard runs lately the pace can read slow; if your recent reps were clearly faster, take the heart rate only. Current LTHR: {current.lthr}.
      </p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <form action={acceptZones}>
          <input type="hidden" name="lthr" value={s.lthr} />
          <input type="hidden" name="lt1_hr" value={s.lt1Hr ?? ""} />
          <input type="hidden" name="pace" value={s.thresholdPace ?? ""} />
          <input type="hidden" name="what" value="hr" />
          <button type="submit" className="small-btn">Use LTHR {s.lthr}</button>
        </form>
        {s.changes.length > 1 || s.changes[0]?.startsWith("threshold pace") ? (
          <form action={acceptZones}>
            <input type="hidden" name="lthr" value={s.lthr} />
            <input type="hidden" name="lt1_hr" value={s.lt1Hr ?? ""} />
            <input type="hidden" name="pace" value={s.thresholdPace ?? ""} />
            <input type="hidden" name="what" value="all" />
            <button type="submit" className="quiet small-btn">Use heart rate and pace</button>
          </form>
        ) : null}
        <form action={dismissZones}>
          <input type="hidden" name="key" value={s.key} />
          <button type="submit" className="quiet small-btn">Not now</button>
        </form>
      </div>
    </section>
  );
}
