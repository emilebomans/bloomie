// The append-only activity log (athlete_events). Every action from every tab
// writes one row. A failed write never breaks the action it records.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ChangeSource } from "../../engine/changes/changes.ts";

export type AthleteEvent = {
  type: string;
  source: ChangeSource;
  entity?: string;
  entityId?: string | number | null;
  payload?: Record<string, unknown>;
};

/** userId only with the admin client (cron, scripts); the user's client fills it from the session. */
export async function emitEvent(db: SupabaseClient, e: AthleteEvent, userId?: string): Promise<void> {
  try {
    const { error } = await db.from("athlete_events").insert({
      ...(userId ? { user_id: userId } : {}),
      type: e.type,
      source: e.source,
      entity: e.entity ?? null,
      entity_id: e.entityId === undefined || e.entityId === null ? null : String(e.entityId),
      payload: e.payload ?? {},
    });
    if (error) console.error(`emitEvent ${e.type}: ${error.message}`);
  } catch (err) {
    console.error(`emitEvent ${e.type}:`, err);
  }
}

export type EventRow = { id: number; at: string; type: string; source: ChangeSource; entity: string | null; entity_id: string | null; payload: Record<string, unknown> };

export async function recentEvents(db: SupabaseClient, limit = 50, type?: string): Promise<EventRow[]> {
  let q = db.from("athlete_events").select("id, at, type, source, entity, entity_id, payload").order("at", { ascending: false }).limit(limit);
  if (type) q = q.eq("type", type);
  const { data } = await q;
  return (data ?? []) as EventRow[];
}
