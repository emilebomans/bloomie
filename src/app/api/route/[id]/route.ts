// Sprint 19: a route as GPX or as a .FIT course for the watch.
//   /api/route/12?format=gpx   /api/route/12?format=fit
import { createClient } from "@/lib/supabase/server.ts";
import { buildGpx, courseFit, routeFileName, type Pt, type RouteSport } from "@/engine/routes/route.ts";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const format = new URL(req.url).searchParams.get("format") === "fit" ? "fit" : "gpx";
  const db = await createClient();
  const { data: me } = await db.auth.getUser();
  if (!me.user) return new Response("Sign in first", { status: 401 });
  const { data } = await db.from("routes").select("name, sport, geometry").eq("id", Number(id)).maybeSingle();
  const r = data as { name: string; sport: RouteSport; geometry: Pt[] } | null;
  if (!r) return new Response("Not found", { status: 404 });
  const body = format === "fit" ? courseFit(r.name, r.sport, r.geometry) : buildGpx(r.name, r.geometry);
  return new Response(body as BodyInit, {
    headers: {
      "Content-Type": format === "fit" ? "application/octet-stream" : "application/gpx+xml",
      "Content-Disposition": `attachment; filename="${routeFileName(r.name, format)}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
