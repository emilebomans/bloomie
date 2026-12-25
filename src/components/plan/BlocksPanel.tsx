// Availability blocks on the Calendar: add travel, illness or a heavy work
// week, and the plan is rebuilt around it. Removing a block undoes its changes.
import type { AvailabilityBlock } from "@/engine/compiler/compile.ts";
import { addBlock, deleteBlock } from "@/app/plan/compiler-actions.ts";

const KIND = { travel: "Travel", illness: "Ill", work: "Heavy work week" } as const;
const fmt = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

export function BlocksPanel({ blocks, today }: { blocks: AvailabilityBlock[]; today: string }) {
  return (
    <details className="panel" style={{ marginBottom: 12 }} open={false}>
      <summary style={{ cursor: "pointer" }}>
        <strong>Away, ill or busy?</strong> <span className="small muted">Add a block and the plan rebuilds around it{blocks.length ? ` · ${blocks.length} coming up` : ""}</span>
      </summary>
      {blocks.length ? (
        <ul className="small" style={{ paddingLeft: 18 }}>
          {blocks.map((b) => (
            <li key={b.id} style={{ marginBottom: 4 }}>
              {KIND[b.kind]}{b.note ? ` (${b.note})` : ""}: {fmt(b.start)}{b.end !== b.start ? ` to ${fmt(b.end)}` : ""}
              {b.missing.length ? `, no ${b.missing.map((m) => (m === "run" ? "running" : m)).join(", ")}` : ""}{" "}
              <form action={deleteBlock} style={{ display: "inline" }}>
                <input type="hidden" name="id" value={b.id} />
                <button type="submit" className="quiet small-btn">Remove and undo its changes</button>
              </form>
            </li>
          ))}
        </ul>
      ) : null}
      <form action={addBlock} className="form-grid" style={{ marginTop: 10 }}>
        <div className="field">
          <label htmlFor="b-kind">What</label>
          <select id="b-kind" name="kind" defaultValue="travel">
            <option value="travel">Travel</option>
            <option value="illness">Ill</option>
            <option value="work">Heavy work week</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="b-start">From</label>
          <input id="b-start" name="start" type="date" min={today} defaultValue={today} required />
        </div>
        <div className="field">
          <label htmlFor="b-end">To</label>
          <input id="b-end" name="end" type="date" min={today} defaultValue={today} required />
        </div>
        <div className="field">
          <label htmlFor="b-note">Note</label>
          <input id="b-note" name="note" placeholder="London" maxLength={80} />
        </div>
        <fieldset className="field" style={{ border: 0, padding: 0 }}>
          <legend className="small muted">For travel: what&apos;s missing?</legend>
          {(["run", "gym", "bike", "pool"] as const).map((m) => (
            <label key={m} className="small" style={{ marginRight: 10, display: "inline-flex", gap: 4, alignItems: "center" }}>
              <input type="checkbox" name={`missing_${m}`} /> {m === "run" ? "No running" : `No ${m}`}
            </label>
          ))}
        </fieldset>
        <div className="field">
          <button type="submit">Add and rebuild</button>
        </div>
      </form>
      <p className="small muted" style={{ marginBottom: 0 }}>
        Ill: rest, then three easier days. Travel: sessions that need what&apos;s missing are swapped; a key run with no running possible moves to a free day of the same week. Heavy work: one key session stays, the rest 45 min at most. Every change is checked by the rules and can be undone.
      </p>
    </details>
  );
}
