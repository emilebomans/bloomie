# Sprint 19: Routes

Built Dec 21, 2026. Step 4 of the navigation plan. The Routes tab is live in the menu.

## Round trips by distance

- Pick a start (a saved place from Nutrition → Settings, "use where I am", or a typed address), a distance and what for (road bike, gravel, mountain bike, run). Bloomie makes 3 loops and shows them on one map in three colours, each with distance and climbing.
- **How:** `loopWaypoints` (`src/engine/routes/route.ts`) puts 4 waypoints on a circle through the start, turned by a seed, sized so the straight lines × 1.3 (roads wind) match the distance. A router joins them on real roads. A loop more than 25% off the asked distance is rebuilt once with its circle scaled.
- **Router:** BRouter's public server (OpenStreetMap, no key; profile fastbike for road, trekking for gravel and MTB, hiking-mountain for runs, trekking as fallback). Checked Dec 21: it answers with GeoJSON [lon, lat, elevation] points. With `GRAPHHOPPER_API_KEY` set, GraphHopper's own round-trip mode is used instead (racingbike / bike / mtb / foot). `BROUTER_URL` points at your own BRouter if you run one.
- **Belgian node network:** with the box ticked (bikes only), the waypoints move to the nearest fietsknooppunt / point-nœud (OSM `rcn_ref`) within 1.5 km, from the Overpass API, so loops stay on cycle-friendly roads; the cards list the node numbers in order. If no nodes come back (Overpass busy or none nearby), the page says so and uses plain loops. Not yet tested against Overpass from here.
- Unsaved loops are kept for a day. Save one with a name.

## Saved and imported

- Saved routes: name, sport, distance, climbing, source; map on click; GPX and .FIT downloads; delete.
- **GPX import** (Komoot, a club, a friend; up to 5 MB): track or route points, name from the file, simplified to ~8 m, distance and climbing (changes under 2 m ignored). Route sites are not scraped.

## From the plan

- Every planned ride or run (session page and Plan → To do) has *Find a route*: Routes opens with the distance prefilled (the session's own distance, or its minutes at about 26 km/h road, 21 gravel, 16 MTB, or your easy pace running: threshold pace × 1.25) and *Use for <day>* attaches the loop. The session page then shows the route with its downloads.
- **For the coming week** on Routes: the next 7 days' rides and runs, with the attached route or saved routes within 15% of the distance.

## To the watch

- **.FIT course** (`courseFit`): file type course, positions, distance and an easy-pace timeline (7.5 m/s road, 6 gravel and MTB, 2.9 running) so Virtual Partner works; copy to GARMIN/NewFiles over USB. Checked by decoding with Garmin's FIT SDK. GPX for anything else. Automatic push comes with the Garmin foundations sprint.

## Data

Migration 0018: `routes` (name, sport, source generated/gpx, saved, batch, seed, start, distance, climbing, node refs, geometry [lon, lat, ele] simplified, provider, plan_session_id). RLS "own rows". Downloads at `/api/route/<id>?format=gpx|fit` (signed in only).

## Map

Leaflet with OpenStreetMap tiles and attribution, loaded in the browser only. Fine for personal use under OSM's tile policy; a heavier user would need a tile provider.

## Tests

`src/engine/sprint19.test.ts`: offset/haversine, loop length for 3 seeds and determinism, node snapping, distance and climbing with noise, simplify, GPX in (tracks, routes, quotes, bad points, CDATA names) and out, the .FIT course through Garmin's decoder, distances for sessions. 272 tests, 269 pass and 3 replay tests skip.
