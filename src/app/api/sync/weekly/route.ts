// Sunday evening: next week's re-plan and the weekly note. Times are in vercel.json.
import type { NextRequest } from "next/server";
import { runJob } from "@/lib/cron.ts";
import { weeklyJob } from "@/lib/sync-recent.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300; // the most Vercel's Fluid compute allows on Hobby

export const GET = (request: NextRequest) => runJob(request, () => weeklyJob());
