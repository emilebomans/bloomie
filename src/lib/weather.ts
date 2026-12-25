// The forecast for your usual training hour, from Open-Meteo (free, no key),
// stored in weather_daily with the pace slowdown it gives. Fetched by the
// scheduled syncs for today and tomorrow, and by Today if it's missing.
import type { SupabaseClient } from "@supabase/supabase-js";
import { heatSlowdown, type Heat } from "../engine/plan/heat.ts";
import { addDays } from "../engine/metrics/dates.ts";

/** Where and when you usually train. Change them in Settings → System. */
export type TrainingPlace = { name: string; lat: number; lon: number; hour: number };
export const DEFAULT_PLACE: TrainingPlace = { name: "Rebecq", lat: 50.664, lon: 4.134, hour: 7 };

export async function trainingPlace(db: SupabaseClient, userId?: string): Promise<TrainingPlace> {
  let q = db.from("settings").select("value").eq("key", "training_place");
  if (userId) q = q.eq("user_id", userId);
  const { data } = await q.maybeSingle();
  const v = (data as { value: Partial<TrainingPlace> } | null)?.value;
  return v && typeof v.lat === "number" && typeof v.lon === "number" ? { ...DEFAULT_PLACE, ...v } : DEFAULT_PLACE;
}

type Hourly = { time: string[]; temperature_2m: number[]; dew_point_2m: number[] };

export async function fetchForecast(p: TrainingPlace, timeZone: string): Promise<Hourly> {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${p.lat}&longitude=${p.lon}&hourly=temperature_2m,dew_point_2m&forecast_days=3&timezone=${encodeURIComponent(timeZone)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(5000), cache: "no-store" });
  if (!res.ok) throw new Error(`Open-Meteo ${res.status}`);
  const j = (await res.json()) as { hourly?: Hourly };
  if (!j.hourly?.time?.length) throw new Error("Open-Meteo: no hourly data");
  return j.hourly;
}

/** Stores the forecast at your training hour for `today` and the next day. */
export async function storeWeather(db: SupabaseClient, today: string, timeZone: string, userId?: string): Promise<number> {
  const p = await trainingPlace(db, userId);
  const h = await fetchForecast(p, timeZone);
  const rows = [];
  for (const date of [today, addDays(today, 1)]) {
    const i = h.time.indexOf(`${date}T${String(p.hour).padStart(2, "0")}:00`);
    if (i < 0) continue;
    const heat = heatSlowdown(h.temperature_2m[i], h.dew_point_2m[i]);
    rows.push({ ...(userId ? { user_id: userId } : {}), date, hour: p.hour, temp_c: heat.tempC, dew_point_c: heat.dewC, slowdown_pct: heat.slowdownPct, place: p.name, fetched_at: new Date().toISOString() });
  }
  if (!rows.length) return 0;
  const { error } = await db.from("weather_daily").upsert(rows, { onConflict: "user_id,date" });
  if (error) throw new Error(`weather_daily: ${error.message}`);
  return rows.length;
}

export type DayHeat = Heat & { hour: number; place: string | null };

/** The stored heat for a day, fetching today's forecast first if it's missing. Never throws. */
export async function heatFor(db: SupabaseClient, date: string, today: string, timeZone: string): Promise<DayHeat | null> {
  try {
    let { data } = await db.from("weather_daily").select("hour, temp_c, dew_point_c, place").eq("date", date).maybeSingle();
    if (!data && (date === today || date === addDays(today, 1))) {
      await storeWeather(db, today, timeZone);
      ({ data } = await db.from("weather_daily").select("hour, temp_c, dew_point_c, place").eq("date", date).maybeSingle());
    }
    const w = data as { hour: number; temp_c: number; dew_point_c: number; place: string | null } | null;
    if (!w) return null;
    return { ...heatSlowdown(Number(w.temp_c), Number(w.dew_point_c)), hour: w.hour, place: w.place };
  } catch {
    return null;
  }
}
