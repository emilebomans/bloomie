// Every change to the plan, newest first, each with Undo.
import Link from "next/link";
import { createClient } from "@/lib/supabase/server.ts";
import { recentPlanChanges } from "@/lib/data/plan-changes.ts";
import { ChangeLine } from "@/components/plan/PlanChanges.tsx";

export const dynamic = "force-dynamic";

export default async function PlanHistory() {
  const db = await createClient();
  const changes = await recentPlanChanges(db, { limit: 100 });
  return (
    <main className="narrow">
      <div className="page-head">
        <div>
          <p className="small muted" style={{ marginBottom: 4 }}>
            <Link href="/plan">Plan</Link> · <Link href="/calendar">Calendar</Link>
          </p>
          <h1>Plan history</h1>
          <p className="muted sub small">Every change to your plan, from you, the morning rules or the coach. Undo puts the sessions back as they were; the undo shows here too, and can itself be undone.</p>
        </div>
      </div>
      <section className="panel changes">
        {changes.length ? changes.map((v) => <ChangeLine key={v.id} v={v} back="/plan/history" />) : <p className="muted small" style={{ margin: 0 }}>No changes yet.</p>}
      </section>
    </main>
  );
}
