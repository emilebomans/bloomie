// Sprint 19: Routes — loop waypoints, node snapping, stats, simplify, GPX in
// and out, the .FIT course, distances for planned sessions.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Decoder, Stream } from "@garmin/fitsdk";
import { buildGpx, courseFit, distanceForSession, haversine, loopWaypoints, offset, parseGpx, rng, routeFileName, routeStats, ROAD_FACTOR, simplify, snapToNodes, type Pt } from "./routes/route.ts";

const REBECQ = { lat: 50.664, lon: 4.134 };

test("offset and haversine agree", () => {
  const p = offset(REBECQ, 5000, 90);
  assert.ok(Math.abs(haversine(REBECQ, p) - 5000) < 1);
});

test("a loop starts and ends at the start and its straight-line length fits the asked distance", () => {
  for (const seed of [1, 42, 9999]) {
    const w = loopWaypoints(REBECQ, 40, seed);
    assert.equal(w.length, 6);
    assert.deepEqual(w[0], REBECQ);
    assert.deepEqual(w[w.length - 1], REBECQ);
    let straight = 0;
    for (let i = 1; i < w.length; i++) straight += haversine(w[i - 1], w[i]);
    const roadKm = (straight * ROAD_FACTOR) / 1000;
    assert.ok(roadKm > 32 && roadKm < 48, `seed ${seed}: ${roadKm.toFixed(1)} km`);
  }
  assert.notDeepEqual(loopWaypoints(REBECQ, 40, 1)[2], loopWaypoints(REBECQ, 40, 2)[2], "different seeds, different loops");
  assert.deepEqual(loopWaypoints(REBECQ, 40, 7), loopWaypoints(REBECQ, 40, 7), "same seed, same loop");
  const r = rng(3);
  assert.ok([r(), r(), r()].every((x) => x >= 0 && x < 1));
});

test("snapping moves inner waypoints to nearby nodes and keeps the start", () => {
  const w = loopWaypoints(REBECQ, 30, 5);
  const nodes = w.slice(1, -1).map((p, i) => ({ ...offset(p, 300, 45), ref: String(10 + i) }));
  nodes.push({ ...offset(REBECQ, 50000, 0), ref: "99" });
  const s = snapToNodes(w, nodes);
  assert.deepEqual(s.wps[0], REBECQ);
  assert.deepEqual(s.refs, ["10", "11", "12", "13"]);
  assert.ok(haversine(s.wps[1], nodes[0]) < 1);
  assert.deepEqual(snapToNodes(w, [{ ...offset(REBECQ, 50000, 0), ref: "1" }]).refs, [], "too far: unchanged");
});

const LINE: Pt[] = Array.from({ length: 201 }, (_, i) => {
  const p = offset(REBECQ, i * 50, 90);
  return [p.lon, p.lat, 100 + 20 * Math.sin(i / 20) + (i % 2 ? 0.5 : -0.5)];
});

test("stats: distance, and climbing without counting noise", () => {
  const s = routeStats(LINE);
  assert.ok(Math.abs(s.distanceM - 10000) < 5);
  assert.ok(s.ascentM! > 40 && s.ascentM! < 90, `ascent ${s.ascentM}`);
  assert.equal(routeStats(LINE.map((p) => [p[0], p[1], null] as Pt)).ascentM, null);
});

test("simplify keeps a straight line's ends and a corner", () => {
  const straight = simplify(LINE.map((p) => [p[0], p[1], null] as Pt));
  assert.equal(straight.length, 2);
  const corner: Pt[] = [...LINE.slice(0, 50), ...Array.from({ length: 50 }, (_, i) => { const p = offset({ lat: LINE[49][1], lon: LINE[49][0] }, (i + 1) * 50, 0); return [p.lon, p.lat, null] as Pt; })];
  assert.equal(simplify(corner).length, 3);
});

test("GPX: tracks or routes, either quote style, out and back in", () => {
  const xml = `<?xml version="1.0"?><gpx><trk><name><![CDATA[Zondag rondje]]></name><trkseg>
    <trkpt lat="50.664" lon="4.134"><ele>98.5</ele></trkpt>
    <trkpt lon='4.140' lat='50.670'/>
    <trkpt lat="999" lon="4"/>
  </trkseg></trk></gpx>`;
  const g = parseGpx(xml);
  assert.equal(g.name, "Zondag rondje");
  assert.equal(g.pts.length, 2);
  assert.deepEqual(g.pts[0], [4.134, 50.664, 98.5]);
  assert.equal(g.pts[1][2], null);
  assert.equal(parseGpx(`<gpx><rte><rtept lat="1" lon="2"></rtept></rte></gpx>`).pts.length, 1);
  const back = parseGpx(buildGpx("A & B <loop>", LINE));
  assert.equal(back.name, "A & B <loop>");
  assert.equal(back.pts.length, LINE.length);
  assert.ok(Math.abs(back.pts[100][0] - LINE[100][0]) < 1e-6);
});

test(".FIT course decodes with its positions, distance and timing", () => {
  const bytes = courseFit("Rebecq 10", "road", LINE, new Date("2026-12-21T09:00:00Z"));
  const d = new Decoder(Stream.fromByteArray(Array.from(bytes)));
  assert.ok(d.isFIT());
  const { messages, errors } = d.read();
  assert.equal(errors.length, 0);
  assert.equal(messages.fileIdMesgs[0].type, "course");
  assert.equal(messages.courseMesgs[0].name, "Rebecq 10");
  assert.equal(messages.recordMesgs.length, LINE.length);
  const last = messages.recordMesgs[LINE.length - 1];
  assert.ok(Math.abs(Number(last.distance) - 10000) < 10);
  assert.ok(Math.abs((Number(last.positionLat) * 180) / 2 ** 31 - LINE[200][1]) < 1e-5);
  assert.ok(Math.abs(Number(messages.lapMesgs[0].totalDistance) - 10000) < 10);
  assert.equal(routeFileName("Rebecq 10 — zondag!", "fit"), "Rebecq-10-zondag.fit");
});

test("distance for a planned session", () => {
  assert.equal(distanceForSession({ minutes: 120, distanceM: null, sport: "road" }), 52);
  assert.equal(distanceForSession({ minutes: 60, distanceM: null, sport: "run", easyPaceSPerKm: 360 }), 10);
  assert.equal(distanceForSession({ minutes: 90, distanceM: 42000, sport: "road" }), 42);
  assert.equal(distanceForSession({ minutes: 5, distanceM: null, sport: "run" }), 3);
});
