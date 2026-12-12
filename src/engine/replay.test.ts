// Replay tests: recompute session load, fitness and threshold estimates from
// your own history and check them against the values stored when the fixture
// was exported. Needs test/fixtures/history.json (`npm run fixture`); skipped
// without it, as in CI.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ZoneHistoryRow } from "./metrics/load.ts";
import { scoreSession, type LoadMethod } from "./load/score.ts";
import { sportThresholdsOn, type SportProfileRow } from "./load/profiles.ts";
import { loadByFamily } from "./load/series.ts";
import { sportFamily } from "./shared/sports.ts";
import { estimateThreshold, CS_WINDOW_DAYS, type ProfileInput } from "./metrics/threshold.ts";
import { addDays } from "./metrics/dates.ts";
import { compareRows, describe as describeCmp } from "./shared/compare.ts";

const PATH = join(dirname(fileURLToPath(import.meta.url)), "../../test/fixtures/history.json");
const OUTDOOR = ["running", "trail_running", "track_running", "street_running", "ultra_run"];

type Act = { id: number; local_date: string; sport: string; duration_s: number | null; distance_m: number | null; avg_hr: number | null; gap_speed_mps: number | null; tss: number | null; tss_method: string | null; load_override?: LoadMethod | null; np?: string | null; moving?: string | null; vo2: string | null };
type Lap = { activity_id: number; duration_s: number | null; distance_m: number | null; avg_hr: number | null };
type Fixture = {
  exportedOn: string;
  activities: Act[];
  laps: Lap[];
  zones: ZoneHistoryRow[];
  sportProfiles?: SportProfileRow[];
  rpe?: { activity_id: number; rpe: number }[];
  dailyLoad: Record<string, unknown>[];
  profiles: { activity_id: number; local_date: string; sport: string; best: ProfileInput["profile"]["best"]; segments: ProfileInput["profile"]["segments"] }[];
  estimates: Record<string, unknown>[];
};

const fx: Fixture | null = existsSync(PATH) ? (JSON.parse(readFileSync(PATH, "utf8")) as Fixture) : null;
const skip = fx ? false : "no fixture: run `npm run fixture` on your Mac";
const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));

function scores(f: Fixture) {
  const lapsBy = new Map<number, Lap[]>();
  for (const l of f.laps) lapsBy.set(l.activity_id, [...(lapsBy.get(l.activity_id) ?? []), l]);
  const rpe = new Map((f.rpe ?? []).map((r) => [r.activity_id, Number(r.rpe)]));
  return f.activities.map((a) => {
    const r = scoreSession(
      {
        sport: a.sport,
        durationS: Number(a.duration_s ?? 0),
        distanceM: n(a.distance_m),
        avgHr: n(a.avg_hr),
        gradeAdjustedSpeedMps: n(a.gap_speed_mps),
        laps: (lapsBy.get(a.id) ?? []).map((l) => ({ durationS: Number(l.duration_s ?? 0), distanceM: n(l.distance_m), avgHr: n(l.avg_hr) })),
        movingS: n(a.moving),
        normalizedPowerW: n(a.np),
        rpe: rpe.get(a.id) ?? null,
      },
      sportThresholdsOn(f.zones, f.sportProfiles ?? [], a.local_date),
      a.load_override ?? null,
    );
    return { id: a.id, tss: r.tss, method: r.method };
  });
}

test("replay: session load (TSS) for every activity matches the stored value", { skip }, () => {
  const f = fx as Fixture;
  if (!f.zones.length) return;
  const c = compareRows(
    f.activities.map((a) => ({ id: a.id, tss: a.tss, method: a.tss_method })),
    scores(f),
    (r) => String(r.id),
    ["tss", "method"],
  );
  assert.equal(c.mismatches.length, 0, describeCmp("TSS", c));
});

test("replay: fitness, fatigue and form for every day, and on 10 fixed dates", { skip }, () => {
  const f = fx as Fixture;
  const acts = f.activities.map((a) => ({ date: a.local_date, family: sportFamily(a.sport), tss: Number(a.tss ?? 0) }));
  const days = acts.map((a) => a.date).sort();
  if (!days.length) return;
  const stored = f.dailyLoad.filter((r) => String(r.date) <= f.exportedOn);
  const last = String(stored.at(-1)?.date ?? days.at(-1));
  const fresh = loadByFamily(acts, days[0], last > (days.at(-1) as string) ? last : (days.at(-1) as string)).combined as unknown as Record<string, unknown>[];
  const c = compareRows(stored, fresh, (r) => String(r.date), ["tss", "ctl", "atl", "tsb", "ramp7"], 0.0011);
  assert.equal(c.mismatches.length, 0, describeCmp("Daily load", c));
  // Ten dates spread over the history, so a shift anywhere shows up by name.
  const fixed = Array.from({ length: 10 }, (_, i) => stored[Math.floor(((stored.length - 1) * i) / 9)]).filter(Boolean);
  const byDate = new Map(fresh.map((r) => [String(r.date), r]));
  for (const s of fixed) assert.equal(Number(byDate.get(String(s.date))?.ctl), Number(s.ctl), `fitness on ${s.date}`);
});

test("replay: threshold estimates match the stored ones", { skip }, () => {
  const f = fx as Fixture;
  if (!f.estimates.length) return;
  const runs: ProfileInput[] = f.profiles.filter((p) => OUTDOOR.includes(p.sport)).map((p) => ({ date: p.local_date, profile: { best: p.best, segments: p.segments } }));
  const vo2 = f.activities.filter((a) => a.vo2 !== null).map((a) => ({ date: a.local_date, v: Number(a.vo2) }));
  const fresh = f.estimates.map((s) => {
    const date = String(s.date);
    const v = vo2.filter((x) => x.date <= date && x.date > addDays(date, -CS_WINDOW_DAYS)).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
    const e = estimateThreshold({ date, runs, vo2max: v ? v.v : null });
    return { date, quality: e.quality, cs_mps: e.csMps, lt2_mps: e.lt2Mps, lt1_mps: e.lt1Mps, lthr: e.lthr, lt1_hr: e.lt1Hr, hr_at_12kmh: e.hrAtRefSpeed };
  });
  const c = compareRows(f.estimates, fresh, (r) => String(r.date), ["quality", "cs_mps", "lt2_mps", "lt1_mps", "lthr", "lt1_hr", "hr_at_12kmh"]);
  assert.equal(c.mismatches.length, 0, describeCmp("Threshold estimates", c));
});
