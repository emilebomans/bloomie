import { createClient } from "@/lib/supabase/server.ts";
import { todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { loadEfforts } from "@/lib/data/peaks.ts";
import { PeaksView } from "@/components/PeaksView.tsx";

export const dynamic = "force-dynamic";

export default async function PeaksPage() {
  const db = await createClient();
  return <PeaksView efforts={await loadEfforts(db)} today={todayIso(TIME_ZONE)} />;
}
