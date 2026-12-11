// Second-by-second data for one activity, read from its stored .FIT file and
// reduced to a few hundred points for charts.
import type { SupabaseClient } from "@supabase/supabase-js";
import { parseFit } from "../garmin/fit.ts";
import { toStream, type Stream } from "../stream.ts";

export async function loadStream(db: SupabaseClient, fitPath: string | null): Promise<Stream | null> {
  if (!fitPath) return null;
  const { data, error } = await db.storage.from("fit-files").download(fitPath);
  if (error || !data) return null;
  const { records } = parseFit(new Uint8Array(await data.arrayBuffer()));
  return toStream(records);
}
