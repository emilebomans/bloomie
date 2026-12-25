// Zones (with Bloomie's own threshold estimate alongside) and shoes.
import Link from "next/link";
import { createClient } from "@/lib/supabase/server.ts";
import { fmtDayShort, fmtPace, num } from "@/engine/shared/format.ts";
import type { ZoneRow } from "@/lib/data/zones.ts";
import { addShoe, saveZones, toggleShoe } from "./actions.ts";

export const dynamic = "force-dynamic";

type Estimate = {
  date: string;
  quality: "good" | "low" | "none";
  lt2_mps: number | null;
  lt1_mps: number | null;
  lthr: number | null;
  lt1_hr: number | null;
  cs_mps: number | null;
  details: { notes?: string[] };
};

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string }> }) {
  const { saved, error } = await searchParams;
  const db = await createClient();
  const [zonesRes, estRes, shoesRes, usage] = await Promise.all([
    db.from("zones").select("id, valid_from, lthr, resting_hr, max_hr, lt1_hr, threshold_pace_s_per_km, notes").order("valid_from", { ascending: false }),
    db.from("threshold_estimates").select("date, quality, lt2_mps, lt1_mps, lthr, lt1_hr, cs_mps, details").neq("quality", "none").order("date", { ascending: false }).limit(1),
    db.from("shoes").select("id, name, start_km, retired").order("created_at"),
    db.from("workout_logs").select("shoe_id, activities(distance_m)").not("shoe_id", "is", null),
  ]);
  const zones = (zonesRes.data ?? []) as ZoneRow[];
  const z = zones[0] ?? null;
  const est = (estRes.data?.[0] ?? null) as Estimate | null;
  const shoes = (shoesRes.data ?? []) as { id: number; name: string; start_km: number; retired: boolean }[];
  const kmByShoe = new Map<number, number>();
  for (const u of (usage.data ?? []) as unknown as { shoe_id: number; activities: { distance_m: number | null } | null }[]) {
    kmByShoe.set(u.shoe_id, (kmByShoe.get(u.shoe_id) ?? 0) + Number(u.activities?.distance_m ?? 0) / 1000);
  }
  const pace = (s: number | null | undefined) => (s ? `${Math.floor(Number(s) / 60)}:${String(Math.round(Number(s) % 60)).padStart(2, "0")}` : "");

  return (
    <main className="narrow">
      <div className="page-head">
        <h1>Settings</h1>
        <div className="row" style={{ gap: 6 }}>
          <Link href="/settings/sports" className="button quiet">Sports</Link>
          <Link href="/settings/memory" className="button quiet">What Bloomie knows</Link>
          <Link href="/settings/calendar" className="button quiet">Calendar</Link>
          <Link href="/settings/connections" className="button quiet">Connections</Link>
          <Link href="/settings/system" className="button quiet">System</Link>
        </div>
      </div>
      {error ? <p className="notice warn" role="alert">{error === "zones" ? "Threshold HR and resting HR are both needed." : "Give the shoes a name."}</p> : null}

      <h2>Zones</h2>
      <div className="panel">
        {est ? (
          <div className="notice" style={{ marginBottom: 16 }}>
            <p style={{ marginBottom: 6 }}>
              <strong>Estimate from your training, {fmtDayShort(est.date)}</strong>
              {est.quality === "low" ? " (low confidence)" : ""}
            </p>
            <p style={{ marginBottom: 6 }}>
              Threshold {fmtPace(num(est.lt2_mps))}/km{est.lthr ? ` at ${Math.round(Number(est.lthr))} bpm` : ""}. Easy ceiling {fmtPace(num(est.lt1_mps))}/km
              {est.lt1_hr ? ` at ${Math.round(Number(est.lt1_hr))} bpm` : ""}.
            </p>
            {(est.details?.notes ?? []).map((n) => (
              <p key={n} className="small muted" style={{ marginBottom: 4 }}>{n}</p>
            ))}
            <p className="small muted" style={{ marginBottom: 0 }}>To use it, copy the values into the form below and save.</p>
          </div>
        ) : (
          <p className="notice" style={{ marginBottom: 16 }}>No threshold estimate yet. It appears once runs with .FIT files are loaded.</p>
        )}

        <form action={saveZones}>
          {saved === "zones" ? <p className="saved" role="status">Saved. New zones apply from today.</p> : null}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: "0 16px" }}>
            <div className="field"><label htmlFor="lthr">Threshold HR (bpm)</label><input id="lthr" name="lthr" inputMode="numeric" defaultValue={z?.lthr ?? ""} required /></div>
            <div className="field"><label htmlFor="threshold_pace">Threshold pace (m:ss /km)</label><input id="threshold_pace" name="threshold_pace" defaultValue={pace(z?.threshold_pace_s_per_km)} placeholder="4:50" /></div>
            <div className="field"><label htmlFor="lt1_hr">Easy ceiling HR (bpm)</label><input id="lt1_hr" name="lt1_hr" inputMode="numeric" defaultValue={z?.lt1_hr ?? ""} placeholder={z ? String(Math.round(z.lthr * 0.88)) : ""} /></div>
            <div className="field"><label htmlFor="resting_hr">Resting HR (bpm)</label><input id="resting_hr" name="resting_hr" inputMode="numeric" defaultValue={z?.resting_hr ?? ""} required /></div>
            <div className="field"><label htmlFor="max_hr">Max HR (bpm)</label><input id="max_hr" name="max_hr" inputMode="numeric" defaultValue={z?.max_hr ?? ""} /></div>
          </div>
          <div className="field"><label htmlFor="notes">Note, such as where the numbers came from</label><input id="notes" name="notes" /></div>
          <button type="submit">Save zones</button>
        </form>

        {zones.length > 1 ? (
          <div className="table-wrap" style={{ marginTop: 20 }}>
            <table>
              <thead><tr><th>From</th><th>Threshold HR</th><th>Threshold pace</th><th>Easy ceiling</th><th>Resting</th><th>Max</th></tr></thead>
              <tbody>
                {zones.map((r) => (
                  <tr key={r.id}>
                    <td>{fmtDayShort(r.valid_from)}</td>
                    <td>{r.lthr}</td>
                    <td>{pace(r.threshold_pace_s_per_km)}</td>
                    <td>{r.lt1_hr ?? ""}</td>
                    <td>{r.resting_hr}</td>
                    <td>{r.max_hr ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>

      <h2>Shoes</h2>
      <div className="panel">
        {saved === "shoes" ? <p className="saved" role="status">Saved</p> : null}
        {shoes.length ? (
          <div className="table-wrap" style={{ marginBottom: 16 }}>
            <table>
              <thead><tr><th>Shoes</th><th>Distance</th><th></th></tr></thead>
              <tbody>
                {shoes.map((s) => (
                  <tr key={s.id}>
                    <td>{s.name}{s.retired ? <span className="muted"> (retired)</span> : null}</td>
                    <td>{Math.round(Number(s.start_km) + (kmByShoe.get(s.id) ?? 0))} km</td>
                    <td>
                      <form action={toggleShoe}>
                        <input type="hidden" name="id" value={s.id} />
                        <input type="hidden" name="retired" value={String(s.retired)} />
                        <button type="submit" className="quiet">{s.retired ? "Bring back" : "Retire"}</button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted">No shoes yet. Add a pair to track its distance from your workout logs.</p>
        )}
        <form action={addShoe} className="row" style={{ alignItems: "flex-end" }}>
          <div className="field" style={{ flex: "2 1 200px", marginBottom: 0 }}><label htmlFor="name">Name</label><input id="name" name="name" placeholder="Pegasus 41" /></div>
          <div className="field" style={{ flex: "1 1 120px", marginBottom: 0 }}><label htmlFor="start_km">Distance already on them (km)</label><input id="start_km" name="start_km" inputMode="decimal" defaultValue="0" /></div>
          <button type="submit">Add shoes</button>
        </form>
      </div>
    </main>
  );
}
