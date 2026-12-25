// Workouts you add by hand from the Calendar (Sprint 15).
//
// Planned: a simple Workout (one steady block at the session type's zone) so
// everything downstream – the guard, the compiler, compliance, the session
// page and the .FIT export – treats it like any library session.
//
// Done: an activity row for a session the watch didn't record (a gym class, a
// swim without the watch, a run on a borrowed treadmill). Its load is scored
// like any other activity: pace or heart rate when given, else time × RPE.
import type { Block, SessionType, Workout, Zone } from "./library.ts";

export type CustomSport = "running" | "cycling" | "swimming" | "strength" | "other";
export const CUSTOM_SPORTS: { key: CustomSport; label: string }[] = [
  { key: "running", label: "Run" },
  { key: "cycling", label: "Bike" },
  { key: "swimming", label: "Swim" },
  { key: "strength", label: "Strength" },
  { key: "other", label: "Other" },
];

export const CUSTOM_TYPES: { key: SessionType; label: string }[] = [
  { key: "easy", label: "Easy" },
  { key: "long", label: "Long" },
  { key: "threshold", label: "Threshold" },
  { key: "hard", label: "Hard (VO2max, race pace)" },
  { key: "strength", label: "Strength" },
  { key: "core", label: "Core or mobility" },
  { key: "cross", label: "Cross-training" },
  { key: "race", label: "Race" },
  { key: "rest", label: "Rest" },
];

/** The zone a whole custom session is held at, for its targets and planned TSS. */
const ZONE: Record<SessionType, Zone> = {
  easy: "easy",
  long: "easy",
  strides: "easy",
  threshold: "subthreshold",
  hard: "threshold",
  race: "race",
  strength: "open",
  core: "recovery",
  cross: "easy",
  rest: "recovery",
};

/** The Workout sport field for a custom sport. */
export function workoutSport(s: CustomSport): Workout["sport"] {
  return s === "running" ? "running" : s === "cycling" ? "cycling" : s === "swimming" ? "swimming" : "training";
}

export type CustomPlanInput = { sport: CustomSport; type: SessionType; minutes: number; title?: string | null; notes?: string | null; distanceKm?: number | null };

export function validatePlanInput(x: CustomPlanInput): string[] {
  const p: string[] = [];
  if (!CUSTOM_SPORTS.some((s) => s.key === x.sport)) p.push("Pick a sport.");
  if (!CUSTOM_TYPES.some((t) => t.key === x.type)) p.push("Pick a session type.");
  if (x.type !== "rest" && (!Number.isFinite(x.minutes) || x.minutes < 5 || x.minutes > 600)) p.push("Duration must be between 5 and 600 minutes.");
  if (x.distanceKm != null && (!Number.isFinite(x.distanceKm) || x.distanceKm <= 0 || x.distanceKm > 300)) p.push("Distance must be between 0 and 300 km.");
  return p;
}

const sportWord: Record<CustomSport, string> = { running: "run", cycling: "ride", swimming: "swim", strength: "strength", other: "session" };

export function defaultTitle(x: Pick<CustomPlanInput, "sport" | "type" | "minutes">): string {
  if (x.type === "rest") return "Rest day";
  if (x.type === "race") return "Race";
  if (x.sport === "strength") return x.type === "core" ? `Core ${x.minutes} min` : `Strength ${x.minutes} min`;
  const t = CUSTOM_TYPES.find((c) => c.key === x.type)?.label.split(" ")[0] ?? "";
  return `${t} ${sportWord[x.sport]} ${x.minutes} min`;
}

/** A one-block Workout for a hand-added planned session. */
export function customWorkout(x: CustomPlanInput): Workout {
  const minutes = x.type === "rest" ? 0 : Math.round(x.minutes);
  const name = (x.title ?? "").trim().slice(0, 80) || defaultTitle({ ...x, minutes });
  const zone = ZONE[x.type];
  const label = x.type === "rest" ? "Rest" : (x.notes ?? "").trim().slice(0, 60) || name;
  const blocks: Block[] = minutes ? [{ kind: "active", label, seconds: minutes * 60, zone }] : [];
  const group: Workout["group"] = x.sport === "swimming" ? "Swim" : x.sport === "cycling" ? "Bike" : x.sport === "strength" ? "Strength and core" : x.type === "threshold" ? "Norwegian threshold" : x.type === "hard" ? "Hard" : x.type === "easy" || x.type === "long" ? "Easy and long" : "Other";
  return {
    key: "custom",
    name,
    type: x.sport === "strength" && x.type !== "core" ? "strength" : x.type,
    sport: workoutSport(x.sport),
    group,
    summary: (x.notes ?? "").trim().slice(0, 300) || "Added by you from the Calendar.",
    blocks,
  };
}

// ---------- done (manual activities) ----------

/** Garmin-style sport keys for manual activities, so sport families, colours and load methods all work. */
export const MANUAL_SPORT_KEY: Record<CustomSport, string> = {
  running: "running",
  cycling: "cycling",
  swimming: "lap_swimming",
  strength: "strength_training",
  other: "other",
};

export type ManualDoneInput = {
  sport: CustomSport;
  date: string; // YYYY-MM-DD, local
  time: string; // HH:MM, local
  minutes: number;
  title?: string | null;
  distanceKm?: number | null;
  avgHr?: number | null;
  elevationM?: number | null;
  rpe?: number | null;
  feel?: number | null;
  notes?: string | null;
};

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export function validateDoneInput(x: ManualDoneInput, today: string): string[] {
  const p: string[] = [];
  if (!CUSTOM_SPORTS.some((s) => s.key === x.sport)) p.push("Pick a sport.");
  if (!ISO.test(x.date)) p.push("Pick a date.");
  else if (x.date > today) p.push("A done workout can't be in the future: add it as planned instead.");
  if (!HHMM.test(x.time)) p.push("Start time must look like 07:30.");
  if (!Number.isFinite(x.minutes) || x.minutes < 1 || x.minutes > 1440) p.push("Duration must be between 1 and 1,440 minutes.");
  if (x.distanceKm != null && (!Number.isFinite(x.distanceKm) || x.distanceKm <= 0 || x.distanceKm > 500)) p.push("Distance must be between 0 and 500 km.");
  if (x.avgHr != null && (!Number.isFinite(x.avgHr) || x.avgHr < 40 || x.avgHr > 230)) p.push("Average heart rate must be between 40 and 230.");
  if (x.elevationM != null && (!Number.isFinite(x.elevationM) || x.elevationM < 0 || x.elevationM > 10000)) p.push("Climb must be between 0 and 10,000 m.");
  if (x.rpe != null && (!Number.isInteger(x.rpe) || x.rpe < 1 || x.rpe > 10)) p.push("RPE must be 1 to 10.");
  if (x.feel != null && (!Number.isInteger(x.feel) || x.feel < 1 || x.feel > 5)) p.push("Feel must be 1 to 5.");
  if (x.avgHr == null && x.rpe == null && !(x.sport === "running" && x.distanceKm)) p.push("Give an RPE (or an average heart rate) so the session counts toward fitness.");
  return p;
}

/** The UTC instant of a local date and time in a time zone (handles summer time). */
export function zonedInstant(date: string, time: string, timeZone: string): Date {
  const guess = new Date(`${date}T${time}:00Z`);
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(guess);
  const g = (t: string) => Number(parts.find((x) => x.type === t)?.value);
  const shown = Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute"));
  return new Date(guess.getTime() - (shown - guess.getTime()));
}

/**
 * The activities row for a manual session. `garmin_id` is negative so it can
 * never collide with a Garmin id and the sync never touches it; `raw.manual`
 * marks it everywhere else.
 */
export function manualActivityRow(x: ManualDoneInput, timeZone: string, nowMs: number) {
  const seconds = Math.round(x.minutes * 60);
  const distance = x.distanceKm ? Math.round(x.distanceKm * 1000) : null;
  const start = zonedInstant(x.date, x.time, timeZone);
  const name = (x.title ?? "").trim().slice(0, 80) || `${CUSTOM_SPORTS.find((s) => s.key === x.sport)?.label ?? "Session"} (added by hand)`;
  return {
    garmin_id: -Math.abs(Math.floor(nowMs)),
    start_time: start.toISOString(),
    local_date: x.date,
    name,
    sport: MANUAL_SPORT_KEY[x.sport],
    duration_s: seconds,
    moving_s: seconds,
    distance_m: distance,
    avg_hr: x.avgHr ?? null,
    max_hr: null,
    avg_speed_mps: distance ? Math.round((distance / seconds) * 1000) / 1000 : null,
    gap_speed_mps: null,
    elevation_gain_m: x.elevationM ?? null,
    tss: null,
    tss_method: null,
    fit_path: null,
    source: "manual",
    raw: { manual: true, addedAt: new Date(nowMs).toISOString() },
  };
}
