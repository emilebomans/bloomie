// Sprint 19: routers. BRouter's public server (OpenStreetMap, no key) joins
// Bloomie's loop waypoints on real roads by default; with GRAPHHOPPER_API_KEY
// set, GraphHopper's own round-trip mode is used instead. Belgium's cycling
// node network (fietsknooppunten / points-nœuds) comes from OpenStreetMap
// through the Overpass API.
import type { SupabaseClient } from "@supabase/supabase-js";
import { loopWaypoints, routeStats, simplify, snapToNodes, type LatLon, type Pt, type RouteSport } from "../engine/routes/route.ts";

const BROUTER = process.env.BROUTER_URL ?? "https://brouter.de/brouter";
const BROUTER_PROFILE: Record<RouteSport, string[]> = { road: ["fastbike", "trekking"], gravel: ["trekking"], mtb: ["trekking"], run: ["hiking-mountain", "trekking"] };
const GH_PROFILE: Record<RouteSport, string[]> = { road: ["racingbike", "bike"], gravel: ["bike"], mtb: ["mtb", "bike"], run: ["foot"] };

export type Candidate = { seed: number; pts: Pt[]; nodes: string[]; provider: string; distanceM: number; ascentM: number | null; descentM: number | null };

async function brouter(wps: LatLon[], sport: RouteSport): Promise<Pt[]> {
  let last = "";
  for (const profile of BROUTER_PROFILE[sport]) {
    const url = `${BROUTER}?lonlats=${wps.map((w) => `${w.lon.toFixed(6)},${w.lat.toFixed(6)}`).join("|")}&profile=${profile}&alternativeidx=0&format=geojson`;
    const res = await fetch(url, { signal: AbortSignal.timeout(20000), cache: "no-store" });
    if (!res.ok) {
      last = `BRouter ${res.status}: ${(await res.text()).slice(0, 160)}`;
      continue;
    }
    const j = (await res.json()) as { features?: { geometry?: { coordinates?: number[][] } }[] };
    const c = j.features?.[0]?.geometry?.coordinates ?? [];
    if (c.length > 1) return c.map((p) => [p[0], p[1], p.length > 2 && Number.isFinite(p[2]) ? p[2] : null]);
    last = "BRouter returned no line";
  }
  throw new Error(last || "BRouter failed");
}

async function graphhopperLoop(start: LatLon, km: number, seed: number, sport: RouteSport, key: string): Promise<Pt[]> {
  let last = "";
  for (const profile of GH_PROFILE[sport]) {
    const res = await fetch(`https://graphhopper.com/api/1/route?key=${encodeURIComponent(key)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ profile, points: [[start.lon, start.lat]], algorithm: "round_trip", "round_trip.distance": Math.round(km * 1000), "round_trip.seed": seed, points_encoded: false, elevation: true, instructions: false }),
      signal: AbortSignal.timeout(20000),
      cache: "no-store",
    });
    if (!res.ok) {
      last = `GraphHopper ${res.status}: ${(await res.text()).slice(0, 160)}`;
      continue;
    }
    const j = (await res.json()) as { paths?: { points?: { coordinates?: number[][] } }[] };
    const c = j.paths?.[0]?.points?.coordinates ?? [];
    if (c.length > 1) return c.map((p) => [p[0], p[1], p.length > 2 ? p[2] : null]);
  }
  throw new Error(last || "GraphHopper failed");
}

/** Node-network points (rcn_ref) around a place, from OpenStreetMap. Empty on any failure. */
export async function networkNodes(at: LatLon, radiusM: number): Promise<(LatLon & { ref: string })[]> {
  const q = `[out:json][timeout:15];node["rcn_ref"](around:${Math.round(Math.min(radiusM, 30000))},${at.lat.toFixed(5)},${at.lon.toFixed(5)});out;`;
  try {
    const res = await fetch("https://overpass-api.de/api/interpreter", { method: "POST", body: new URLSearchParams({ data: q }), signal: AbortSignal.timeout(20000), cache: "no-store" });
    if (!res.ok) return [];
    const j = (await res.json()) as { elements?: { lat: number; lon: number; tags?: { rcn_ref?: string } }[] };
    return (j.elements ?? []).filter((e) => e.tags?.rcn_ref).map((e) => ({ lat: e.lat, lon: e.lon, ref: e.tags!.rcn_ref! }));
  } catch {
    return [];
  }
}

/**
 * Three loops of about `km` from `start`, different seeds. Each is checked
 * against the asked distance; a loop more than 25% off is retried once with
 * its waypoints scaled.
 */
export async function makeLoops(start: LatLon, km: number, sport: RouteSport, opts: { nodes: boolean; seed: number }): Promise<{ loops: Candidate[]; errors: string[]; nodesFound: number }> {
  const gh = process.env.GRAPHHOPPER_API_KEY;
  const nodes = opts.nodes && sport !== "run" ? await networkNodes(start, (km * 1000) / 2.5) : [];
  const errors: string[] = [];
  const one = async (seed: number): Promise<Candidate | null> => {
    try {
      let refs: string[] = [];
      const build = async (scale: number) => {
        if (gh && !nodes.length) return { pts: await graphhopperLoop(start, km * scale, seed, sport, gh), provider: "GraphHopper" };
        let wps = loopWaypoints(start, km * scale, seed);
        if (nodes.length) ({ wps, refs } = snapToNodes(wps, nodes));
        return { pts: await brouter(wps, sport), provider: "BRouter" };
      };
      let r = await build(1);
      let d = routeStats(r.pts).distanceM / 1000;
      if (Math.abs(d - km) / km > 0.25) {
        r = await build(km / d);
        d = routeStats(r.pts).distanceM / 1000;
      }
      const s = routeStats(r.pts);
      return { seed, pts: simplify(r.pts), nodes: refs, provider: r.provider, distanceM: s.distanceM, ascentM: s.ascentM, descentM: s.descentM };
    } catch (e) {
      errors.push(e instanceof Error ? e.message : String(e));
      return null;
    }
  };
  const loops = (await Promise.all([0, 1, 2].map((i) => one(opts.seed + i * 7919)))).filter((x): x is Candidate => x !== null);
  return { loops, errors, nodesFound: nodes.length };
}

export type RouteRow = {
  id: number;
  name: string;
  sport: RouteSport;
  source: "generated" | "gpx";
  saved: boolean;
  batch: string | null;
  distance_m: number;
  ascent_m: number | null;
  nodes: string[];
  geometry: Pt[];
  provider: string | null;
  plan_session_id: number | null;
  created_at: string;
};
export const ROUTE_COLS = "id, name, sport, source, saved, batch, distance_m, ascent_m, nodes, geometry, provider, plan_session_id, created_at";

export async function loadRoutes(db: SupabaseClient, q: { saved?: boolean; batch?: string }): Promise<RouteRow[]> {
  let x = db.from("routes").select(ROUTE_COLS).order("created_at", { ascending: false }).limit(60);
  if (q.saved !== undefined) x = x.eq("saved", q.saved);
  if (q.batch) x = x.eq("batch", q.batch);
  const { data, error } = await x;
  if (error) return [];
  return ((data ?? []) as RouteRow[]).map((r) => ({ ...r, distance_m: Number(r.distance_m), ascent_m: r.ascent_m === null ? null : Number(r.ascent_m) }));
}
