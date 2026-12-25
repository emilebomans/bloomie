// Read-only MCP server for Claude, ChatGPT and other MCP clients.
// Sign in with the personal token from Settings → System, as
// "Authorization: Bearer <token>" or ?token=<token> in the URL.
import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin.ts";
import { requireEnv, TIME_ZONE } from "@/lib/env.ts";
import { todayIso, addDays } from "@/engine/metrics/dates.ts";
import { CoachTools } from "@/lib/coach/tools.ts";
import { getAthleteState } from "@/lib/data/state.ts";
import { loadLevels } from "@/lib/data/compiler.ts";
import { handleRpc, tokenMatches, type McpTool } from "@/lib/mcp.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const range = { type: "object", properties: { from: { type: "string", description: "YYYY-MM-DD" }, to: { type: "string", description: "YYYY-MM-DD" } } };

function tools(): McpTool[] {
  const db = createAdminClient();
  const today = todayIso(TIME_ZONE);
  const c = new CoachTools(db, today);
  return [
    {
      name: "get_state",
      description: "Today's snapshot: readiness score and its parts, fitness/fatigue/form, today's and tomorrow's sessions, zones, rolling threshold estimate, next race, top Insights gaps and progression levels.",
      inputSchema: { type: "object", properties: {} },
      run: async () => ({ state: await getAthleteState(db, today), levels: await loadLevels(db, today) }),
    },
    { name: "get_activities", description: "Completed activities between two dates (max 120 days; default the last 28): sport, minutes, km, average HR, TSS, feel and RPE.", inputSchema: range, run: (a) => c.run("get_activities", { from: a.from ?? addDays(today, -28), to: a.to ?? today }) },
    { name: "get_plan", description: "Planned sessions between two dates (max 63 days; default the next 14) with steps, status and the plan's weekly targets.", inputSchema: range, run: (a) => c.run("get_plan", { from: a.from ?? today, to: a.to ?? addDays(today, 13) }) },
    { name: "get_insights", description: "Every Insights gap card (finding, target, research, action) and each area's status.", inputSchema: { type: "object", properties: {} }, run: () => c.run("get_insights", {}) },
  ];
}

async function authorised(req: NextRequest): Promise<boolean> {
  const given = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? req.nextUrl.searchParams.get("token");
  if (!given) return false;
  const db = createAdminClient();
  const { data } = await db.from("settings").select("value").eq("user_id", requireEnv("BLOOMIE_USER_ID")).eq("key", "mcp.token_hash").maybeSingle();
  return tokenMatches(given, typeof data?.value === "string" ? data.value : null);
}

export async function POST(req: NextRequest) {
  if (!(await authorised(req))) return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32001, message: "Unauthorized: create a token in Bloomie, Settings → System." } }, { status: 401 });
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400 });
  }
  const list = tools();
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map((m) => handleRpc(m, list)))).filter(Boolean);
    return out.length ? NextResponse.json(out) : new NextResponse(null, { status: 202 });
  }
  const out = await handleRpc(body as Parameters<typeof handleRpc>[0], list);
  return out ? NextResponse.json(out) : new NextResponse(null, { status: 202 });
}

export async function GET() {
  return NextResponse.json({ error: "Use POST (MCP over HTTP). This server doesn't stream." }, { status: 405, headers: { allow: "POST" } });
}
