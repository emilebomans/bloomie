// Sprint 19: routes. Round trips by distance, built from a few waypoints
// around the start (a router then joins them on real roads), optionally
// snapped to Belgium's cycling node network; GPX in and out; distance and
// climbing; a .FIT course for the watch.
import { Encoder, Profile } from "@garmin/fitsdk";

export type LatLon = { lat: number; lon: number };
/** One point: longitude, latitude, elevation (m) when known. */
export type Pt = [number, number, number | null];
export type RouteSport = "road" | "gravel" | "mtb" | "run";
export const SPORT_LABEL: Record<RouteSport, string> = { road: "Road bike", gravel: "Gravel", mtb: "Mountain bike", run: "Run" };

const R = 6371000;
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

export function haversine(a: LatLon, b: LatLon): number {
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** The point `m` metres from `p` on a compass bearing. */
export function offset(p: LatLon, m: number, bearingDeg: number): LatLon {
  const d = m / R;
  const b = rad(bearingDeg);
  const la = rad(p.lat);
  const lat2 = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(b));
  const lon2 = rad(p.lon) + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(lat2));
  return { lat: deg(lat2), lon: deg(lon2) };
}

/** Small deterministic random numbers, so a seed always gives the same loop. */
export function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** Roads wind: a loop's road distance is about 1.3× the straight lines between its points. */
export const ROAD_FACTOR = 1.3;

/**
 * Waypoints for a round trip of about `km`: a polygon of `n` corners on a
 * circle through the start, turned by the seed. Starts and ends at the start.
 */
export function loopWaypoints(start: LatLon, km: number, seed: number, n = 4): LatLon[] {
  const r = rng(seed);
  const straight = (km * 1000) / ROAD_FACTOR;
  // A regular polygon with n+1 corners (the start is one) and this perimeter.
  const corners = n + 1;
  const radius = straight / (2 * corners * Math.sin(Math.PI / corners));
  const heading = r() * 360;
  const centre = offset(start, radius, heading);
  const back = (heading + 180) % 360;
  const pts: LatLon[] = [];
  for (let i = 1; i <= n; i++) {
    const jitter = (r() - 0.5) * (300 / corners);
    pts.push(offset(centre, radius * (0.9 + r() * 0.2), back + (360 / corners) * i + jitter));
  }
  return [start, ...pts, start];
}

/** Moves each inner waypoint to the nearest node of the cycling network within `maxM` (start and finish stay). */
export function snapToNodes(wps: LatLon[], nodes: (LatLon & { ref: string })[], maxM = 1500): { wps: LatLon[]; refs: string[] } {
  const refs: string[] = [];
  const out = wps.map((w, i) => {
    if (i === 0 || i === wps.length - 1 || !nodes.length) return w;
    let best: (LatLon & { ref: string }) | null = null;
    let bd = Infinity;
    for (const n of nodes) {
      const d = haversine(w, n);
      if (d < bd) {
        bd = d;
        best = n;
      }
    }
    if (best && bd <= maxM) {
      refs.push(best.ref);
      return { lat: best.lat, lon: best.lon };
    }
    return w;
  });
  return { wps: out, refs };
}

export type RouteStats = { distanceM: number; ascentM: number | null; descentM: number | null; minEle: number | null; maxEle: number | null };

/** Distance and climbing; elevation smoothed by ignoring changes under 2 m so noise doesn't add up. */
export function routeStats(pts: Pt[]): RouteStats {
  let dist = 0;
  let up = 0;
  let down = 0;
  let ref: number | null = null;
  let min: number | null = null;
  let max: number | null = null;
  for (let i = 0; i < pts.length; i++) {
    if (i) dist += haversine({ lat: pts[i - 1][1], lon: pts[i - 1][0] }, { lat: pts[i][1], lon: pts[i][0] });
    const e = pts[i][2];
    if (e === null) continue;
    min = min === null ? e : Math.min(min, e);
    max = max === null ? e : Math.max(max, e);
    if (ref === null) ref = e;
    else if (e - ref >= 2) {
      up += e - ref;
      ref = e;
    } else if (ref - e >= 2) {
      down += ref - e;
      ref = e;
    }
  }
  const hasEle = pts.some((p) => p[2] !== null);
  return { distanceM: Math.round(dist), ascentM: hasEle ? Math.round(up) : null, descentM: hasEle ? Math.round(down) : null, minEle: min === null ? null : Math.round(min), maxEle: max === null ? null : Math.round(max) };
}

/** Douglas–Peucker in metres, to keep stored and drawn lines small. */
export function simplify(pts: Pt[], tolM = 8): Pt[] {
  if (pts.length < 3) return pts;
  const lat0 = rad(pts[0][1]);
  const xy = pts.map((p) => [rad(p[0]) * Math.cos(lat0) * R, rad(p[1]) * R]);
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let worst = -1;
    let wd = 0;
    const [ax, ay] = xy[a];
    const [bx, by] = xy[b];
    const len = Math.hypot(bx - ax, by - ay) || 1e-9;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((bx - ax) * (ay - xy[i][1]) - (ax - xy[i][0]) * (by - ay)) / len;
      if (d > wd) {
        wd = d;
        worst = i;
      }
    }
    if (worst > 0 && wd > tolM) {
      keep[worst] = 1;
      stack.push([a, worst], [worst, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

// ---------- GPX ----------

const attr = (tag: string, name: string) => tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']+)["']`))?.[1] ?? null;

/** Track points (or route points) from a GPX file, with its name. Read without a DOM; tolerant of either quote style. */
export function parseGpx(xml: string): { name: string | null; pts: Pt[] } {
  const name = xml.match(/<name>\s*(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?\s*<\/name>/)?.[1]?.trim() || null;
  const pts: Pt[] = [];
  const re = /<(trkpt|rtept)\b([^>]*?)(\/>|>([\s\S]*?)<\/\1>)/g;
  for (const m of xml.matchAll(re)) {
    const lat = Number(attr(m[2], "lat"));
    const lon = Number(attr(m[2], "lon"));
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    const ele = m[4]?.match(/<ele>\s*([-\d.]+)\s*<\/ele>/)?.[1];
    pts.push([lon, lat, ele !== undefined && Number.isFinite(Number(ele)) ? Number(ele) : null]);
  }
  const plain = name?.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&") ?? null;
  return { name: plain ? plain.slice(0, 120) : null, pts };
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function buildGpx(name: string, pts: Pt[]): string {
  const body = pts.map((p) => `<trkpt lat="${p[1].toFixed(6)}" lon="${p[0].toFixed(6)}">${p[2] !== null ? `<ele>${p[2].toFixed(1)}</ele>` : ""}</trkpt>`).join("\n      ");
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Bloomie" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>${esc(name)}</name></metadata>
  <trk>
    <name>${esc(name)}</name>
    <trkseg>
      ${body}
    </trkseg>
  </trk>
</gpx>
`;
}

// ---------- .FIT course ----------

const semi = (d: number) => Math.round((d * 2 ** 31) / 180);
const FIT_SPORT: Record<RouteSport, string> = { road: "cycling", gravel: "cycling", mtb: "cycling", run: "running" };

/** A course file for the watch (copy to GARMIN/NewFiles), timed at an easy pace so Virtual Partner works. */
export function courseFit(name: string, sport: RouteSport, pts: Pt[], now = new Date()): Uint8Array {
  const speed = sport === "run" ? 2.9 : sport === "road" ? 7.5 : 6;
  const enc = new Encoder();
  enc.onMesg(Profile.MesgNum.FILE_ID, { type: "course", manufacturer: "development", product: 0, serialNumber: 0x0b100f, timeCreated: now });
  enc.onMesg(Profile.MesgNum.COURSE, { name: name.slice(0, 15), sport: FIT_SPORT[sport] });
  let dist = 0;
  const t0 = now.getTime();
  const stamp = (m: number) => new Date(t0 + Math.round((m / speed) * 1000));
  const total = routeStats(pts).distanceM;
  enc.onMesg(Profile.MesgNum.LAP, {
    timestamp: stamp(total),
    startTime: now,
    startPositionLat: semi(pts[0][1]),
    startPositionLong: semi(pts[0][0]),
    endPositionLat: semi(pts[pts.length - 1][1]),
    endPositionLong: semi(pts[pts.length - 1][0]),
    totalElapsedTime: total / speed,
    totalTimerTime: total / speed,
    totalDistance: total,
  });
  enc.onMesg(Profile.MesgNum.EVENT, { timestamp: now, event: "timer", eventType: "start" });
  pts.forEach((p, i) => {
    if (i) dist += haversine({ lat: pts[i - 1][1], lon: pts[i - 1][0] }, { lat: p[1], lon: p[0] });
    enc.onMesg(Profile.MesgNum.RECORD, { timestamp: stamp(dist), positionLat: semi(p[1]), positionLong: semi(p[0]), distance: dist, ...(p[2] !== null ? { enhancedAltitude: p[2] } : {}) });
  });
  enc.onMesg(Profile.MesgNum.EVENT, { timestamp: stamp(dist), event: "timer", eventType: "stopAll" });
  return enc.close();
}

export const routeFileName = (name: string, ext: "gpx" | "fit") => `${name.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "route"}.${ext}`;

// ---------- from the plan ----------

/** A sensible loop length for a planned session: its own distance, or minutes at an easy speed for the sport. */
export function distanceForSession(s: { minutes: number; distanceM: number | null; sport: RouteSport; easyPaceSPerKm?: number | null }): number {
  if (s.distanceM && s.distanceM > 1000) return Math.round(s.distanceM / 1000);
  const kmh = s.sport === "run" ? 3600 / (s.easyPaceSPerKm ?? 360) : s.sport === "road" ? 26 : s.sport === "gravel" ? 21 : 16;
  return Math.max(3, Math.round((s.minutes / 60) * kmh));
}
