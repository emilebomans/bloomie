// A planned session or a library workout as a .FIT workout file for the watch.
// GET /api/workout?session=123  or  /api/workout?key=thr_5x6
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server.ts";
import { latestZones } from "@/lib/data/zones.ts";
import { planZones, sessionWorkout, SESSION_COLS, type SessionRow } from "@/lib/data/plan.ts";
import { workoutByKey } from "@/engine/plan/library.ts";
import { fitFileName, workoutFit } from "@/engine/plan/fit.ts";
import { heatZones } from "@/engine/plan/heat.ts";
import { heatFor } from "@/lib/weather.ts";
import { todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const db = await createClient();
  const { data: auth } = await db.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const sessionId = Number(request.nextUrl.searchParams.get("session"));
  const key = request.nextUrl.searchParams.get("key") ?? "";
  let workout = null;
  let date: string | undefined;
  if (Number.isInteger(sessionId) && sessionId > 0) {
    const { data } = await db.from("plan_sessions").select(SESSION_COLS).eq("id", sessionId).maybeSingle();
    const s = data as SessionRow | null;
    if (s) {
      workout = sessionWorkout(s);
      date = s.date;
    }
  } else if (/^[a-z0-9_]{1,40}$/.test(key)) workout = workoutByKey(key);
  if (!workout || workout.type === "rest" || workout.type === "race") return NextResponse.json({ error: "no workout to export" }, { status: 404 });

  // On a hot day, pace targets in the file slow down; heart-rate targets don't change.
  const heat = date ? await heatFor(db, date, todayIso(TIME_ZONE), TIME_ZONE) : null;
  const bytes = workoutFit(workout, heatZones(planZones(await latestZones(db)), heat?.slowdownPct ?? 0));
  return new NextResponse(Buffer.from(bytes), {
    headers: {
      "content-type": "application/vnd.ant.fit",
      "content-disposition": `attachment; filename="${fitFileName(workout, date)}"`,
      "cache-control": "no-store",
    },
  });
}
