// Recent plan changes with an Undo button: what changed, who changed it and why.
import Link from "next/link";
import type { VersionRow } from "@/lib/data/plan-changes.ts";
import { undoChange } from "@/app/plan/actions.ts";
import { TIME_ZONE } from "@/lib/env.ts";

export const SOURCE_LABEL = { you: "You", rule: "Morning rules", coach: "Coach", sync: "Sync" } as const;

export function when(at: string): string {
  return new Date(at).toLocaleString("en-GB", { timeZone: TIME_ZONE, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function ChangeLine({ v, back, undo = true }: { v: VersionRow; back: string; undo?: boolean }) {
  return (
    <div className={`change${v.undone_by ? " undone" : ""}`}>
      <div className="change-text">
        <span>{v.summary}</span>
        <span className="small muted">
          {" "}
          {SOURCE_LABEL[v.source]} · {when(v.at)}
          {v.reason ? ` · ${v.reason}` : ""}
          {v.undone_by ? " · undone" : ""}
        </span>
      </div>
      {undo && !v.undone_by ? (
        <form action={undoChange}>
          <input type="hidden" name="version" value={v.id} />
          <input type="hidden" name="back" value={back} />
          <button type="submit" className="quiet small-btn">Undo</button>
        </form>
      ) : null}
    </div>
  );
}

/** The latest changes, for the top of Today, Calendar and a session page. Renders nothing when there are none. */
export function PlanChanges({ changes, back, title = "Recent plan changes" }: { changes: VersionRow[]; back: string; title?: string }) {
  const open = changes.filter((v) => !v.undone_by);
  if (!open.length) return null;
  return (
    <section className="panel changes" aria-label={title}>
      <div className="chart-head">
        <h3>{title}</h3>
        <Link href="/plan/history" className="small">History</Link>
      </div>
      {open.map((v) => (
        <ChangeLine key={v.id} v={v} back={back} />
      ))}
    </section>
  );
}
