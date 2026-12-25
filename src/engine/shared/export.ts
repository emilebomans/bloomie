// Your data as a zip (Sprint 15): every table as JSON, the main ones also as
// CSV, and a README. Pure: lib/export.ts fetches the rows and zips the files.

/** Every table Bloomie keeps for you, in migration order. */
export const EXPORT_TABLES = [
  "zones", "activities", "laps", "daily_health", "daily_load", "lactate_readings", "daily_log", "plan_sessions", "chat_messages", "sync_runs",
  "shoes", "workout_logs", "activity_profiles", "threshold_estimates", "events", "goals", "plans", "insight_responses", "experiments",
  "athlete_events", "plan_versions", "athlete_state", "settings", "sport_profiles", "daily_load_by_sport", "vo2max_readings",
  "weather_daily", "readiness_daily", "activity_analysis", "exercises", "strength_sets", "activity_summaries",
  "progression_levels", "level_history", "availability_blocks", "weekly_replans", "memory_facts", "forecasts", "coach_notes", "provider_usage",
  "brick_groups", "season_queue", "calendar_invites", "calendar_messages", "workout_pushes",
] as const;

/** Also written as CSV, for spreadsheets. */
export const CSV_TABLES = ["activities", "daily_health", "daily_load", "daily_log", "workout_logs", "plan_sessions", "threshold_estimates", "events"];

function cell(v: unknown): string {
  if (v === null || v === undefined) return "";
  const s = typeof v === "object" ? JSON.stringify(v) : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** RFC 4180 CSV; columns are the union of keys in first-seen order. Nested values are JSON. */
export function toCsv(rows: Record<string, unknown>[], omit: string[] = []): string {
  const cols: string[] = [];
  for (const r of rows) for (const k of Object.keys(r)) if (!cols.includes(k) && !omit.includes(k)) cols.push(k);
  return [cols.join(","), ...rows.map((r) => cols.map((c) => cell(r[c])).join(","))].join("\r\n") + "\r\n";
}

export type ExportInput = { exportedAt: string; tables: Record<string, Record<string, unknown>[]>; missing: string[]; fitFiles: number };

export function readme(x: ExportInput): string {
  const lines = [
    "Bloomie export",
    `Made ${x.exportedAt}.`,
    "",
    "json/<table>.json  every row of every table, as stored",
    "csv/<table>.csv    the main tables for spreadsheets (activities without the raw Garmin JSON; it is in json/activities.json)",
    "",
    "Rows per table:",
    ...Object.entries(x.tables).map(([t, r]) => `  ${t}: ${r.length}`),
  ];
  if (x.missing.length) lines.push("", `Not exported (not in this database yet, or not readable): ${x.missing.join(", ")}`);
  lines.push("", `Original .FIT files (${x.fitFiles}) stay in storage; json/activities.json lists each one's fit_path.`, "");
  return lines.join("\n");
}

/** The files of the export, by path. */
export function exportFiles(x: ExportInput): Record<string, string> {
  const files: Record<string, string> = { "README.txt": readme(x) };
  for (const [t, rows] of Object.entries(x.tables)) {
    files[`json/${t}.json`] = JSON.stringify(rows, null, 1);
    if (CSV_TABLES.includes(t)) files[`csv/${t}.csv`] = toCsv(rows, t === "activities" ? ["raw"] : []);
  }
  return files;
}
