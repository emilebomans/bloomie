// What Bloomie knows about you: every fact, where it came from, with confirm,
// edit and delete. Only confirmed facts reach the coach and the plan.
import Link from "next/link";
import { createClient } from "@/lib/supabase/server.ts";
import { loadFacts } from "@/lib/data/memory.ts";
import { addFactAction, confirmFactAction, dismissFactAction, editFactAction, restoreFactAction } from "./actions.ts";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const SOURCE = { you: "You said", coach: "From the coach chat", behaviour: "Found in your training" } as const;

export default async function MemoryPage() {
  const db = await createClient();
  const facts = await loadFacts(db, { includeDismissed: true });
  const pending = facts.filter((f) => !f.confirmed && !f.dismissed);
  const known = facts.filter((f) => f.confirmed && !f.dismissed);
  const deleted = facts.filter((f) => f.dismissed);
  return (
    <main className="narrow">
      <div className="page-head">
        <div>
          <p className="small muted" style={{ marginBottom: 4 }}><Link href="/settings">Settings</Link></p>
          <h1>What Bloomie knows about you</h1>
          <p className="muted sub small">Only confirmed facts are used by the coach and the plan. Patterns found in your training wait here until you say yes.</p>
        </div>
      </div>

      {pending.length ? (
        <section className="panel" aria-label="Remember this?">
          <h3>Remember this?</h3>
          {pending.map((f) => (
            <div key={f.id} className="change">
              <div className="change-text">
                <strong>{f.text}</strong>
                <div className="small muted">{SOURCE[f.source]}{f.evidence ? `: ${f.evidence}` : ""}</div>
                {f.data?.avoid ? <div className="small">If you confirm, the next 4 weeks are rebuilt to keep that time free, and new plans respect it.</div> : null}
              </div>
              <div className="row" style={{ gap: 6 }}>
                <form action={confirmFactAction}><input type="hidden" name="id" value={f.id} /><button type="submit" className="small-btn">Remember</button></form>
                <form action={dismissFactAction}><input type="hidden" name="id" value={f.id} /><button type="submit" className="quiet small-btn">Not true</button></form>
              </div>
            </div>
          ))}
        </section>
      ) : null}

      <section className="panel" aria-label="Confirmed">
        <h3>Confirmed ({known.length})</h3>
        {known.length ? known.map((f) => (
          <div key={f.id} style={{ marginBottom: 12 }}>
            <form action={editFactAction} className="row" style={{ gap: 6 }}>
              <input type="hidden" name="id" value={f.id} />
              <input name="text" defaultValue={f.text} aria-label="Fact" style={{ flex: 1, minWidth: 200 }} maxLength={300} />
              <button type="submit" className="quiet small-btn">Save</button>
            </form>
            <div className="row small muted" style={{ gap: 6, marginTop: 4 }}>
              <span>{SOURCE[f.source]} · {f.kind}{f.data?.avoid ? " · the plan keeps this time free" : ""} · {f.updated_at.slice(0, 10)}</span>
              <form action={dismissFactAction}><input type="hidden" name="id" value={f.id} /><button type="submit" className="quiet small-btn">Delete</button></form>
            </div>
          </div>
        )) : <p className="small muted">Nothing yet. Tell the coach something lasting, confirm a suggestion above, or add one here.</p>}
        <form action={addFactAction} className="row" style={{ gap: 6, marginTop: 10 }}>
          <select name="kind" aria-label="Kind" defaultValue="preference">
            <option value="preference">Preference</option>
            <option value="constraint">Constraint</option>
            <option value="goal">Goal</option>
            <option value="other">Other</option>
          </select>
          <input name="text" placeholder="e.g. My left Achilles flares up after hills" aria-label="New fact" style={{ flex: 1, minWidth: 200 }} maxLength={300} />
          <button type="submit" className="small-btn">Add</button>
        </form>
      </section>

      {deleted.length ? (
        <details className="panel">
          <summary className="small" style={{ cursor: "pointer" }}>Deleted ({deleted.length}): never suggested again</summary>
          {deleted.map((f) => (
            <div key={f.id} className="change small">
              <div className="change-text muted">{f.text}</div>
              <form action={restoreFactAction}><input type="hidden" name="id" value={f.id} /><button type="submit" className="quiet small-btn">Restore</button></form>
            </div>
          ))}
        </details>
      ) : null}
    </main>
  );
}
