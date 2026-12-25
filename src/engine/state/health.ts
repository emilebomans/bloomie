// What's wrong, if anything: missing keys, a failed sync, or no sync for
// more than 12 hours. Pure, so every rule is tested.

export type SyncRun = { started_at: string; finished_at: string | null; ok: boolean | null; summary: { error?: string; warnings?: string[] } | null };
export type Problem = { kind: "key" | "sync_failed" | "sync_stale" | "never_synced"; text: string };
export type Health = { ok: boolean; problems: Problem[]; keys: Record<string, boolean>; lastSync: SyncRun | null; lastOk: SyncRun | null; runs: SyncRun[]; environment: string };

/** Syncs run from 06:00 to 22:00 and at 03:15; 12 h leaves room for a few missed ones without crying wolf. */
export const STALE_HOURS = 12;

export function checkHealth(i: { keys: Record<string, boolean>; required: string[]; runs: SyncRun[]; now: Date; environment: string }): Health {
  const problems: Problem[] = [];
  const missing = i.required.filter((k) => !i.keys[k]);
  if (missing.length) problems.push({ kind: "key", text: `Missing in ${i.environment === "production" ? "Vercel" : `this ${i.environment} environment`}: ${missing.join(", ")}.` });
  const finished = i.runs.filter((r) => r.finished_at);
  const last = finished[0] ?? null;
  const lastOk = finished.find((r) => r.ok) ?? null;
  if (!finished.length) problems.push({ kind: "never_synced", text: "No sync has finished yet." });
  else {
    if (last && last.ok === false) problems.push({ kind: "sync_failed", text: `The last sync failed${last.summary?.error ? `: ${last.summary.error.slice(0, 200)}` : "."}` });
    const ref = lastOk?.finished_at ?? null;
    const hours = ref ? (i.now.getTime() - Date.parse(ref)) / 3_600_000 : Infinity;
    if (hours > STALE_HOURS) problems.push({ kind: "sync_stale", text: ref ? `No successful sync for ${Math.floor(hours)} hours.` : "No sync has succeeded yet." });
  }
  return { ok: problems.length === 0, problems, keys: i.keys, lastSync: last, lastOk, runs: i.runs, environment: i.environment };
}
