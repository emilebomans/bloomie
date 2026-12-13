// The coach's note on Today, the weekly note, and one "Remember this?" card.
import Link from "next/link";
import type { Note } from "@/lib/data/notes.ts";
import type { Fact } from "@/lib/data/memory.ts";
import { confirmFactAction, dismissFactAction, dismissNoteAction } from "@/app/settings/memory/actions.ts";

export function CoachNotes({ notes, remember }: { notes: Note[]; remember: Fact | null }) {
  if (!notes.length && !remember) return null;
  return (
    <>
      {notes.map((n) => (
        <section key={n.id} className="panel coach-note" aria-label={n.kind === "weekly" ? "Weekly note from the coach" : "Note from the coach"} style={{ marginBottom: 16 }}>
          <div className="chart-head">
            <h3>{n.kind === "weekly" ? "Your week, from the coach" : "From the coach"}</h3>
            <form action={dismissNoteAction}>
              <input type="hidden" name="id" value={n.id} />
              <button type="submit" className="quiet small-btn" aria-label="Dismiss">Got it</button>
            </form>
          </div>
          <p style={{ margin: "6px 0 0" }}>{n.text}</p>
          <p className="small" style={{ margin: "6px 0 0" }}>
            {n.link ? <Link href={n.link}>More</Link> : null}
            {n.link ? " · " : ""}
            <Link href="/coach">Ask the coach</Link>
          </p>
        </section>
      ))}
      {remember ? (
        <section className="panel" aria-label="Remember this?" style={{ marginBottom: 16 }}>
          <h3>Remember this?</h3>
          <p style={{ margin: "6px 0 2px" }}>{remember.text}</p>
          <p className="small muted" style={{ margin: "0 0 8px" }}>{remember.evidence}{remember.data?.avoid ? " If you say yes, the next 4 weeks are rebuilt to keep that time free." : ""}</p>
          <div className="row" style={{ gap: 6 }}>
            <form action={confirmFactAction}><input type="hidden" name="id" value={remember.id} /><input type="hidden" name="back" value="/" /><button type="submit" className="small-btn">Remember</button></form>
            <form action={dismissFactAction}><input type="hidden" name="id" value={remember.id} /><input type="hidden" name="back" value="/" /><button type="submit" className="quiet small-btn">Not true</button></form>
            <Link href="/settings/memory" className="small" style={{ alignSelf: "center" }}>Everything Bloomie knows</Link>
          </div>
        </section>
      ) : null}
    </>
  );
}
