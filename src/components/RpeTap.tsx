import Link from "next/link";
import { fmtDayShort, fmtDuration } from "@/engine/shared/format.ts";

export type Unrated = { id: number; name: string | null; sport: string; local_date: string; duration_s: number | null };

const WORDS: Record<number, string> = { 1: "Very easy", 3: "Easy", 5: "Moderate", 7: "Hard", 9: "Very hard", 10: "All-out" };

/** "How hard was it?" for the last few days' sessions without an RPE: one tap saves it and re-scores the load. */
export function RpeTap({ items, action }: { items: Unrated[]; action: (f: FormData) => Promise<void> }) {
  if (!items.length) return null;
  return (
    <section className="panel" aria-label="Rate your sessions" style={{ marginBottom: 16 }}>
      <h3>How hard was it?</h3>
      <p className="small muted" style={{ marginTop: 0 }}>One tap per session (RPE, 1 very easy to 10 all-out). It feeds the load for strength and sessions without pace or heart rate, and the risk model.</p>
      {items.map((a) => (
        <form action={action} key={a.id} className="rpe-row">
          <input type="hidden" name="activity_id" value={a.id} />
          <input type="hidden" name="back" value="today" />
          <div className="small" style={{ marginBottom: 4 }}>
            <Link href={`/activity/${a.id}`}>{a.name ?? a.sport}</Link> <span className="muted">· {fmtDayShort(a.local_date)}{a.duration_s ? `, ${fmtDuration(Number(a.duration_s))}` : ""}</span>
          </div>
          <div className="rpe-taps">
            {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
              <button key={n} type="submit" name="rpe" value={n} className="quiet" title={WORDS[n] ?? undefined} aria-label={`RPE ${n}${WORDS[n] ? `, ${WORDS[n].toLowerCase()}` : ""}`}>{n}</button>
            ))}
          </div>
        </form>
      ))}
    </section>
  );
}
