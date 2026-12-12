// Workout library: every structured session, resolved against your zones.
import Link from "next/link";
import { createClient } from "@/lib/supabase/server.ts";
import { todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { latestZones } from "@/lib/data/zones.ts";
import { planZones } from "@/lib/data/plan.ts";
import { LIBRARY, type Workout } from "@/engine/plan/library.ts";
import { FitLink, WorkoutSteps } from "@/components/plan/WorkoutDetail.tsx";
import { addWorkout } from "../actions.ts";

export const dynamic = "force-dynamic";

const GROUPS: Workout["group"][] = ["Norwegian threshold", "Easy and long", "Hard", "Strength and core", "Other"];

export default async function LibraryPage() {
  const db = await createClient();
  const z = planZones(await latestZones(db));
  const today = todayIso(TIME_ZONE);
  return (
    <main>
      <div className="page-head">
        <div>
          <p className="small muted" style={{ marginBottom: 4 }}><Link href="/plan">Plan</Link></p>
          <h1>Workout library</h1>
          <p className="muted sub">
            Targets come from your zones (LT1 {z.lt1} bpm, LTHR {z.lthr} bpm), so they move when the zones do. Download a session as a .FIT file and copy it to the watch's NewFiles folder over USB, or add it to a day.
          </p>
        </div>
      </div>
      {GROUPS.map((g) => (
        <section key={g}>
          <h2>{g}</h2>
          <div className="insights">
            {LIBRARY.filter((w) => w.group === g).map((w) => (
              <article className="panel" key={w.key} id={w.key}>
                <div className="chart-head">
                  <h3>{w.name}</h3>
                  <span className={`dot-type t-${w.type}`} aria-hidden="true" />
                </div>
                <WorkoutSteps w={w} z={z} />
                <form action={addWorkout} className="row" style={{ marginTop: 10, gap: 6 }}>
                  <input type="hidden" name="key" value={w.key} />
                  <label className="sr-only" htmlFor={`d-${w.key}`}>Date</label>
                  <input id={`d-${w.key}`} type="date" name="date" defaultValue={today} style={{ width: "auto" }} />
                  <select name="slot" aria-label="Time of day" defaultValue="single" style={{ width: "auto" }}>
                    <option value="single">Any time</option>
                    <option value="am">Morning</option>
                    <option value="pm">Afternoon</option>
                  </select>
                  <button type="submit" className="small-btn">Add to calendar</button>
                  <FitLink wkey={w.key} />
                </form>
              </article>
            ))}
          </div>
        </section>
      ))}
    </main>
  );
}
