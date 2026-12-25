import { redirect } from "next/navigation";
import { todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";

export const dynamic = "force-dynamic";

export default function MetricsIndex() {
  redirect(`/metrics/${todayIso(TIME_ZONE)}`);
}
