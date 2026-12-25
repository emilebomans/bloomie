"use server";
// Sprint 19: Routes actions: make loops, save, attach to a planned session, import GPX, delete.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server.ts";
import { emitEvent } from "@/lib/data/events.ts";
import { makeLoops } from "@/lib/routes.ts";
import { geocode, getNutritionSettings, locationsOf, saveNutritionSettings } from "@/lib/nutrition.ts";
import { parseGpx, routeStats, simplify, SPORT_LABEL, type RouteSport } from "@/engine/routes/route.ts";

const str = (f: FormData, k: string, max = 200) => String(f.get(k) ?? "").trim().slice(0, max);
const sportOf = (v: string): RouteSport => (v in SPORT_LABEL ? (v as RouteSport) : "road");
const sessionQ = (f: FormData) => (/^\d+$/.test(str(f, "session", 20)) ? `&session=${str(f, "session", 20)}` : "");

export async function generateLoops(f: FormData) {
  const db = await createClient();
  const sport = sportOf(str(f, "sport", 10));
  const km = Math.max(2, Math.min(250, Number(str(f, "km", 6).replace(",", ".")) || 30));
  const settings = await getNutritionSettings(db);
  let start = locationsOf(settings).find((l) => l.key === str(f, "from", 40)) ?? null;
  const typed = str(f, "address", 200);
  if (typed) {
    const g = await geocode(typed);
    if (!g) redirect(`/routes?error=geocode${sessionQ(f)}`);
    start = { key: "typed", name: typed, lat: g!.lat, lon: g!.lon };
  }
  if (!start) redirect(`/routes?error=start${sessionQ(f)}`);
  const seed = Math.floor(Math.random() * 100000);
  const { loops, errors, nodesFound } = await makeLoops(start!, km, sport, { nodes: f.get("nodes") === "on", seed });
  if (!loops.length) redirect(`/routes?error=router&detail=${encodeURIComponent((errors[0] ?? "").slice(0, 200))}${sessionQ(f)}`);
  // Unsaved loops from earlier days are cleared out.
  await db.from("routes").delete().eq("saved", false).lt("created_at", new Date(Date.now() - 24 * 3600 * 1000).toISOString());
  const batch = `b${Date.now().toString(36)}`;
  const rows = loops.map((l, i) => ({
    name: `${Math.round(l.distanceM / 1000)} km ${SPORT_LABEL[sport].toLowerCase()} loop from ${start!.name} (${String.fromCharCode(65 + i)})`,
    sport,
    source: "generated",
    saved: false,
    batch,
    seed: l.seed,
    start_lat: start!.lat,
    start_lon: start!.lon,
    distance_m: l.distanceM,
    ascent_m: l.ascentM,
    descent_m: l.descentM,
    nodes: l.nodes,
    geometry: l.pts,
    provider: l.provider,
  }));
  const { error } = await db.from("routes").insert(rows);
  if (error) throw new Error(`Routes: ${error.message}`);
  redirect(`/routes?batch=${batch}${sessionQ(f)}${f.get("nodes") === "on" && sport !== "run" && !nodesFound ? "&nonodes=1" : ""}`);
}

export async function saveRoute(f: FormData) {
  const db = await createClient();
  const id = Number(str(f, "id", 20));
  const name = str(f, "name", 120);
  const session = /^\d+$/.test(str(f, "session", 20)) ? Number(str(f, "session", 20)) : null;
  const patch: Record<string, unknown> = { saved: true };
  if (name) patch.name = name;
  if (session) {
    // One route per session: the earlier one is let go.
    await db.from("routes").update({ plan_session_id: null }).eq("plan_session_id", session);
    patch.plan_session_id = session;
  }
  const { error } = await db.from("routes").update(patch).eq("id", id);
  if (error) throw new Error(error.message);
  await emitEvent(db, { type: "route.saved", source: "you", entity: "route", entityId: id, payload: { session } });
  revalidatePath("/routes");
  revalidatePath("/plan", "layout");
  redirect(session ? `/plan/session/${session}?route=1` : `/routes?saved=1&show=${id}`);
}

export async function deleteRoute(f: FormData) {
  const db = await createClient();
  await db.from("routes").delete().eq("id", Number(str(f, "id", 20)));
  revalidatePath("/routes");
  redirect("/routes");
}

export async function importGpx(f: FormData) {
  const file = f.get("gpx");
  if (!(file instanceof File) || !file.size) redirect("/routes?error=nofile");
  if ((file as File).size > 5 * 1024 * 1024) redirect("/routes?error=big");
  const { name, pts } = parseGpx(await (file as File).text());
  if (pts.length < 2) redirect("/routes?error=gpx");
  const s = routeStats(pts);
  const db = await createClient();
  const sport = sportOf(str(f, "sport", 10));
  const { data, error } = await db
    .from("routes")
    .insert({ name: str(f, "name", 120) || name || (file as File).name.replace(/\.gpx$/i, "").slice(0, 120) || "Imported route", sport, source: "gpx", saved: true, start_lat: pts[0][1], start_lon: pts[0][0], distance_m: s.distanceM, ascent_m: s.ascentM, descent_m: s.descentM, geometry: simplify(pts), provider: "GPX" })
    .select("id")
    .single();
  if (error) throw new Error(`Import: ${error.message}`);
  revalidatePath("/routes");
  redirect(`/routes?saved=1&show=${(data as { id: number }).id}`);
}

/** "Here" from the phone, shared with Nutrition, kept 3 hours. */
export async function setRouteHere(f: FormData) {
  const lat = Number(str(f, "lat", 20));
  const lon = Number(str(f, "lon", 20));
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) redirect("/routes?error=here");
  const db = await createClient();
  const s = await getNutritionSettings(db);
  await saveNutritionSettings(db, { ...s, here: { key: "here", name: "Here", lat: Math.round(lat * 1e4) / 1e4, lon: Math.round(lon * 1e4) / 1e4, at: new Date().toISOString() } });
  redirect(`/routes?from=here${sessionQ(f)}`);
}
