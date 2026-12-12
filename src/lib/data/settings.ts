// Feature flags, stored per user in the settings table. A new feature ships
// behind a flag and is switched on in Settings → System once you've tried it.
import type { SupabaseClient } from "@supabase/supabase-js";

export const FLAGS = {
  undo_bar: { label: "Recent plan changes with Undo on Today, Calendar and session pages", default: true },
  health_card: { label: "Warning card on Today when the sync or a key fails", default: true },
} as const;
export type FlagName = keyof typeof FLAGS;

export async function getFlags(db: SupabaseClient): Promise<Record<FlagName, boolean>> {
  const out = Object.fromEntries(Object.entries(FLAGS).map(([k, v]) => [k, v.default])) as Record<FlagName, boolean>;
  const { data } = await db.from("settings").select("key, value").like("key", "flag.%");
  for (const r of (data ?? []) as { key: string; value: unknown }[]) {
    const name = r.key.slice(5) as FlagName;
    if (name in FLAGS && typeof r.value === "boolean") out[name] = r.value;
  }
  return out;
}

export async function getFlag(db: SupabaseClient, name: FlagName): Promise<boolean> {
  return (await getFlags(db))[name];
}

export async function setFlag(db: SupabaseClient, name: FlagName, on: boolean): Promise<void> {
  const { error } = await db.from("settings").upsert({ key: `flag.${name}`, value: on, updated_at: new Date().toISOString() }, { onConflict: "user_id,key" });
  if (error) throw new Error(error.message);
}
