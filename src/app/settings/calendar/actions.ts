"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server.ts";
import { todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { DEFAULT_CALENDAR, validateSettings, type Buffers, type CalendarSettings, type Family } from "@/engine/calendar/block.ts";
import { getCalendarSettings, saveCalendarSettings, syncInvites } from "@/lib/calendar/invites.ts";
import { emitEvent } from "@/lib/data/events.ts";

const FAMS: Family[] = ["run", "bike", "swim", "strength", "other"];
const str = (f: FormData, k: string, max = 200) => String(f.get(k) ?? "").trim().slice(0, max);
const int = (f: FormData, k: string, d: number) => {
  const n = Number(str(f, k, 6));
  return Number.isFinite(n) && str(f, k, 6) !== "" ? Math.round(n) : d;
};

export async function saveCalendar(f: FormData) {
  const db = await createClient();
  const cur = await getCalendarSettings(db);
  const buffers = Object.fromEntries(FAMS.map((k) => [k, { before: int(f, `${k}_before`, cur.buffers[k].before), after: int(f, `${k}_after`, cur.buffers[k].after) }])) as Buffers;
  const next: CalendarSettings = {
    enabled: f.get("enabled") === "on",
    workEmail: str(f, "work_email", 200).toLowerCase() || null,
    title: str(f, "title", 60) || DEFAULT_CALENDAR.title,
    showSessionName: f.get("show_name") === "on",
    private: f.get("private") === "on",
    times: { am: str(f, "time_am", 5) || cur.times.am, pm: str(f, "time_pm", 5) || cur.times.pm, single: str(f, "time_single", 5) || cur.times.single },
    buffers,
    horizonDays: int(f, "horizon", cur.horizonDays),
    location: str(f, "location", 120) || null,
  };
  const problems = validateSettings(next);
  if (next.enabled && !next.workEmail) problems.push("Add the work address the invites go to.");
  if (problems.length) redirect(`/settings/calendar?error=${encodeURIComponent(problems.join(" "))}`);
  await saveCalendarSettings(db, next);
  await emitEvent(db, { type: "settings.calendar", source: "you", entity: "settings", entityId: "calendar", payload: { enabled: next.enabled, horizonDays: next.horizonDays } });
  revalidatePath("/settings/calendar");
  redirect("/settings/calendar?saved=1");
}

export async function syncCalendarNow() {
  const db = await createClient();
  const { data } = await db.auth.getUser();
  if (!data.user) redirect("/login");
  const r = await syncInvites(db, data.user.id, todayIso(TIME_ZONE), TIME_ZONE);
  const msg = r.skipped ?? `Sent ${r.sent}, updated ${r.updated}, cancelled ${r.cancelled}${r.failed ? `, ${r.failed} failed: ${r.errors[0] ?? ""}` : ""}.`;
  revalidatePath("/settings/calendar");
  redirect(`/settings/calendar?synced=${encodeURIComponent(msg.slice(0, 300))}`);
}

/** Sets a session's clock time (or clears it back to the slot's default). */
export async function setSessionTime(f: FormData) {
  const id = Number(f.get("id"));
  const t = str(f, "start_time", 5);
  if (t && !/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) redirect(`/plan/session/${id}?error=${encodeURIComponent("Time must look like 07:30.")}`);
  const db = await createClient();
  const { applyPlanChange } = await import("@/lib/data/plan-changes.ts");
  await applyPlanChange(db, [{ op: "update", table: "plan_sessions", id, patch: { start_time: t || null } }], { source: "you", reason: t ? `Time set to ${t}` : "Time back to the default" });
  revalidatePath(`/plan/session/${id}`);
  revalidatePath("/calendar");
  redirect(`/plan/session/${id}?timed=1`);
}
