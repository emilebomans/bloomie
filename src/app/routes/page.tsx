// Routes (Sprint 19): round trips by distance from home, the office or where
// you are, optionally along Belgium's cycling node network; GPX import; a
// route for a planned ride or run; GPX and .FIT course downloads.
import Link from "next/link";
import { createClient } from "@/lib/supabase/server.ts";
import { addDays, todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { fmtDayShort, fmtDuration } from "@/engine/shared/format.ts";
import { loadRoutes, type RouteRow } from "@/lib/routes.ts";
import { getNutritionSettings, locationsOf } from "@/lib/nutrition.ts";
import { loadSessions, sessionWorkout, type SessionRow } from "@/lib/data/plan.ts";
import { latestZones } from "@/lib/data/zones.ts";
import { distanceForSession, SPORT_LABEL, type RouteSport } from "@/engine/routes/route.ts";
import { RouteMap } from "@/components/routes/RouteMap.tsx";
import { HereButton } from "@/components/nutrition/HereButton.tsx";
import { deleteRoute, generateLoops, importGpx, saveRoute, setRouteHere } from "./actions.ts";

export const dynamic = "force-dynamic";
export const maxDuration = 60; // three routed loops plus the node network

const COLORS = ["#257de0", "#c4452f", "#1f9a78"];
const ERRORS: Record<string, string> = {
  start: "Pick where to start: a saved place, where you are, or an address.",
  geocode: "Couldn't find that address (typed addresses need GOOGLE_MAPS_API_KEY; saved places don't).",
  router: "The router didn't answer with a route. Try again, or a shorter distance.",
  nofile: "Choose a .gpx file.",
  big: "That file is over 5 MB.",
  gpx: "No track points in that file.",
  here: "Your location didn't come through.",
};

/** Which route sport a planned session is, or null for swims, strength and rest. */
function sportFor(s: SessionRow): RouteSport | null {
  const w = sessionWorkout(s);
  if (w?.sport === "cycling" || s.session_type === "cross") return "road";
  if (!w || w.sport === "running") return ["rest", "strength", "core"].includes(s.session_type) ? null : "run";
  return null;
}
const minutesOf = (s: SessionRow) => Math.round((s.planned_duration_s ?? 3600) / 60);

export default async function RoutesPage({ searchParams }: { searchParams: Promise<{ batch?: string; session?: string; show?: string; from?: string; error?: string; detail?: string; saved?: string; nonodes?: string; sport?: string }> }) {
  const q = await searchParams;
  const today = todayIso(TIME_ZONE);
  const db = await createClient();
  const [settings, zones, upcoming, saved] = await Promise.all([getNutritionSettings(db), latestZones(db), loadSessions(db, today, addDays(today, 7)), loadRoutes(db, { saved: true })]);
  const locs = locationsOf(settings);
  const batch = q.batch ? await loadRoutes(db, { batch: q.batch }) : [];
  const shown = q.show ? saved.find((r) => r.id === Number(q.show)) ?? null : null;

  // A planned session to find a route for.
  const session = q.session ? upcoming.find((s) => s.id === Number(q.session)) ?? (await loadSessions(db, addDays(today, -1), addDays(today, 28))).find((s) => s.id === Number(q.session)) ?? null : null;
  const easyPace = zones?.threshold_pace_s_per_km ? Number(zones.threshold_pace_s_per_km) * 1.25 : null;
  const sSport = session ? sportFor(session) : null;
  const defaultKm = session && sSport ? distanceForSession({ minutes: minutesOf(session), distanceM: session.planned_distance_m, sport: sSport, easyPaceSPerKm: easyPace }) : 30;
  const defaultSport: RouteSport = sSport ?? (q.sport && q.sport in SPORT_LABEL ? (q.sport as RouteSport) : "road");

  // Saved routes that fit the coming week's rides and runs (±15%).
  const fits = upcoming
    .map((s) => ({ s, sport: sportFor(s) }))
    .filter((x): x is { s: SessionRow; sport: RouteSport } => x.sport !== null && x.s.status === "planned")
    .map(({ s, sport }) => {
      const km = distanceForSession({ minutes: minutesOf(s), distanceM: s.planned_distance_m, sport, easyPaceSPerKm: easyPace });
      const attached = saved.find((r) => r.plan_session_id === s.id) ?? null;
      const match = saved.filter((r) => (r.sport === "run") === (sport === "run") && Math.abs(r.distance_m / 1000 - km) / km <= 0.15).slice(0, 2);
      return { s, km, sport, attached, match };
    })
    .filter((x) => x.attached || x.match.length || x.s.date <= addDays(today, 3));

  const card = (r: RouteRow, color: string | null, i?: number) => (
    <section className="panel route-card" key={r.id}>
      <div className="chart-head">
        <h3>{color ? <span className="swatch" style={{ background: color }} aria-hidden="true" /> : null}{i !== undefined ? `Loop ${String.fromCharCode(65 + i)}` : r.name}</h3>
        <span className="small muted">{r.provider ?? ""}</span>
      </div>
      <p className="small" style={{ margin: "4px 0" }}>
        <strong>{(r.distance_m / 1000).toFixed(1)} km</strong>{r.ascent_m !== null ? `, ${Math.round(r.ascent_m)} m climbing` : ""}
        {r.nodes.length ? <span className="muted"> · nodes {r.nodes.join(" → ")}</span> : null}
      </p>
      <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
        {!r.saved || session ? (
          <form action={saveRoute} className="row" style={{ gap: 6 }}>
            <input type="hidden" name="id" value={r.id} />
            {session ? <input type="hidden" name="session" value={session.id} /> : null}
            {!r.saved ? <input name="name" aria-label="Name" defaultValue={r.name} style={{ width: 220 }} /> : null}
            <button type="submit" className="small-btn">{session ? `Use for ${fmtDayShort(session.date)}` : "Save"}</button>
          </form>
        ) : null}
        <a className="button quiet small-btn" href={`/api/route/${r.id}?format=gpx`}>GPX</a>
        <a className="button quiet small-btn" href={`/api/route/${r.id}?format=fit`}>.FIT course</a>
        {r.saved ? (
          <form action={deleteRoute}><input type="hidden" name="id" value={r.id} /><button type="submit" className="quiet small-btn">Delete</button></form>
        ) : null}
      </div>
    </section>
  );

  return (
    <main>
      <div className="page-head">
        <div>
          <h1>Routes</h1>
          <p className="muted sub">Round trips by distance, your own GPX files, and a route for each planned ride or run. To the watch as a .FIT course over USB (GARMIN/NewFiles).</p>
        </div>
      </div>
      {q.error && ERRORS[q.error] ? <p className="notice warn" role="alert">{ERRORS[q.error]}{q.detail ? ` (${q.detail})` : ""}</p> : null}
      {q.saved ? <p className="saved" role="status">Saved.</p> : null}
      {q.nonodes ? <p className="notice">No node-network points found nearby, so these loops follow the router's own choice of roads.</p> : null}

      {session ? (
        <p className="notice">Finding a route for <strong>{session.title ?? sessionWorkout(session)?.name}</strong> on {fmtDayShort(session.date)} ({fmtDuration(session.planned_duration_s)}). <Link href="/routes">Cancel</Link></p>
      ) : null}

      <section className="panel">
        <h3>New loop</h3>
        <form action={generateLoops} className="form-grid">
          {session ? <input type="hidden" name="session" value={session.id} /> : null}
          <div className="field">
            <label htmlFor="r-from">Start</label>
            <select id="r-from" name="from" defaultValue={q.from ?? locs[0]?.key ?? ""}>
              {locs.map((l) => <option key={l.key} value={l.key}>{l.name}</option>)}
              {!locs.length ? <option value="">No saved places yet</option> : null}
            </select>
          </div>
          <div className="field"><label htmlFor="r-addr">Or an address</label><input id="r-addr" name="address" placeholder="Street, town" /></div>
          <div className="field"><label htmlFor="r-km">Distance, km</label><input id="r-km" name="km" inputMode="decimal" defaultValue={defaultKm} /></div>
          <div className="field">
            <label htmlFor="r-sport">For</label>
            <select id="r-sport" name="sport" defaultValue={defaultSport}>{Object.entries(SPORT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          </div>
          <div className="field checkbox"><label><input type="checkbox" name="nodes" defaultChecked={defaultSport !== "run"} /> Follow the cycling node network (fietsknooppunten) where there is one</label></div>
          <div><button type="submit">Make 3 loops</button></div>
        </form>
        <p className="small muted" style={{ margin: "8px 0 0" }}>
          <HereButton action={setRouteHere} date={today} /> Places come from Nutrition → Settings (home, office). Loops take up to half a minute.
        </p>
      </section>

      {batch.length ? (
        <>
          <h2>Pick a loop</h2>
          <RouteMap lines={batch.map((r, i) => ({ id: r.id, pts: r.geometry, color: COLORS[i % 3], label: `Loop ${String.fromCharCode(65 + i)}, ${(r.distance_m / 1000).toFixed(1)} km` }))} />
          <div className="dish-grid" style={{ marginTop: 12 }}>{batch.map((r, i) => card(r, COLORS[i % 3], i))}</div>
        </>
      ) : null}

      {shown ? (
        <>
          <h2>{shown.name}</h2>
          <RouteMap lines={[{ id: shown.id, pts: shown.geometry, color: COLORS[0], label: shown.name }]} />
          <div style={{ marginTop: 12 }}>{card(shown, null)}</div>
        </>
      ) : null}

      {fits.length ? (
        <>
          <h2>For the coming week</h2>
          <ul className="todo">
            {fits.map(({ s, km, sport, attached, match }) => (
              <li key={s.id} className="todo-item">
                <span className="todo-mark" aria-hidden="true">{sport === "run" ? "🏃" : "🚴"}</span>
                <span className="todo-day">{fmtDayShort(s.date)}</span>
                <span className="todo-body">
                  <Link href={`/plan/session/${s.id}`}>{s.title ?? sessionWorkout(s)?.name}</Link>
                  <span className="small muted"> about {km} km</span>
                  <span className="small todo-why">
                    {attached ? <>Route: <Link href={`/routes?show=${attached.id}`}>{attached.name}</Link></> : match.length ? <>Fits: {match.map((r, i) => <span key={r.id}>{i ? ", " : ""}<Link href={`/routes?show=${r.id}&session=${s.id}`}>{r.name}</Link></span>)}</> : "No saved route of that length yet."}
                  </span>
                </span>
                <span className="todo-acts"><Link className="button quiet small-btn" href={`/routes?session=${s.id}`}>New loop</Link></span>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      <h2>Saved routes</h2>
      {saved.length ? (
        <div className="panel table-wrap">
          <table>
            <thead><tr><th style={{ textAlign: "left" }}>Route</th><th>For</th><th>Distance</th><th>Climbing</th><th>From</th><th></th></tr></thead>
            <tbody>
              {saved.map((r) => (
                <tr key={r.id}>
                  <td style={{ textAlign: "left", whiteSpace: "normal" }}><Link href={`/routes?show=${r.id}${session ? `&session=${session.id}` : ""}`}>{r.name}</Link></td>
                  <td>{SPORT_LABEL[r.sport]}</td>
                  <td>{(r.distance_m / 1000).toFixed(1)} km</td>
                  <td>{r.ascent_m !== null ? `${Math.round(r.ascent_m)} m` : ""}</td>
                  <td>{r.source === "gpx" ? "GPX" : r.provider ?? ""}</td>
                  <td><a href={`/api/route/${r.id}?format=fit`}>.FIT</a> · <a href={`/api/route/${r.id}?format=gpx`}>GPX</a></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="muted">None yet. Save a loop, or import a GPX file below.</p>
      )}

      <details className="panel" style={{ marginTop: 16 }}>
        <summary>Import a GPX file</summary>
        <form action={importGpx} className="form-grid" style={{ marginTop: 12 }}>
          <div className="field"><label htmlFor="g-file">GPX file (from Komoot, a club or a friend)</label><input id="g-file" type="file" name="gpx" accept=".gpx,application/gpx+xml" required /></div>
          <div className="field"><label htmlFor="g-name">Name (optional)</label><input id="g-name" name="name" /></div>
          <div className="field">
            <label htmlFor="g-sport">For</label>
            <select id="g-sport" name="sport" defaultValue="road">{Object.entries(SPORT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          </div>
          <div><button type="submit">Import</button></div>
        </form>
      </details>
      <p className="small muted" style={{ marginTop: 16 }}>Maps and routing from OpenStreetMap contributors (BRouter{process.env.GRAPHHOPPER_API_KEY ? ", GraphHopper" : ""}); node network from OpenStreetMap via Overpass. Check a new route before riding it.</p>
    </main>
  );
}
