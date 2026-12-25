// Sprint 18: Nutrition data. Settings live under settings.key = 'nutrition'.
// Restaurants come from Google Places (New) Text Search with the key in
// GOOGLE_MAPS_API_KEY, cached per location, query and day, and capped per day
// (NUTRITION_PLACES_DAILY, default 40), since price level and opening hours
// are in Google's paid field tier.
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "../engine/metrics/dates.ts";
import { num } from "../engine/shared/format.ts";
import type { DaySession } from "../engine/nutrition/targets.ts";
import type { Avoid } from "../engine/nutrition/dishes.ts";
import { cacheKey, distanceM, type Place, type PriceLevel } from "../engine/nutrition/places.ts";

export type NutLocation = { key: string; name: string; lat: number; lon: number; address?: string | null };
export type NutritionSettings = {
  weightKg: number | null;
  lunchMax: number;
  dinnerMax: number;
  avoid: Avoid[];
  country: "be" | "uk";
  locations: NutLocation[];
  /** "Here" from the phone, kept for 3 hours. */
  here: (NutLocation & { at: string }) | null;
};
export const NUTRITION_DEFAULTS: NutritionSettings = { weightKg: null, lunchMax: 15, dinnerMax: 30, avoid: [], country: "be", locations: [], here: null };
const KEY = "nutrition";

export async function getNutritionSettings(db: SupabaseClient): Promise<NutritionSettings> {
  const { data } = await db.from("settings").select("value").eq("key", KEY).maybeSingle();
  const v = (data as { value: Partial<NutritionSettings> } | null)?.value ?? {};
  return { ...NUTRITION_DEFAULTS, ...v, locations: Array.isArray(v.locations) ? v.locations : [], avoid: Array.isArray(v.avoid) ? v.avoid : [] };
}

export async function saveNutritionSettings(db: SupabaseClient, s: NutritionSettings): Promise<void> {
  const { error } = await db.from("settings").upsert({ key: KEY, value: s, updated_at: new Date().toISOString() }, { onConflict: "user_id,key" });
  if (error) throw new Error(`Nutrition settings: ${error.message}`);
}

/** Saved places plus "here" while it's fresh. */
export function locationsOf(s: NutritionSettings, now = Date.now()): NutLocation[] {
  const here = s.here && now - new Date(s.here.at).getTime() < 3 * 3600 * 1000 ? [{ ...s.here, key: "here", name: "Here" }] : [];
  return [...here, ...s.locations];
}

// ---------- the day ----------

const SLOT_MIN: Record<string, number> = { am: 7 * 60, pm: 18 * 60 + 30, single: 18 * 60 + 30 };
const hm = (t: string | null) => (t && /^\d\d:\d\d/.test(t) ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)) : null);

/** Planned sessions for a day (not skipped), or what was done if nothing was planned. */
export async function daySessions(db: SupabaseClient, date: string, timeZone: string): Promise<DaySession[]> {
  const { data } = await db.from("plan_sessions").select("date, slot, start_time, session_type, title, planned_duration_s, planned_tss, status").eq("date", date).neq("status", "skipped").neq("status", "moved");
  const planned = ((data ?? []) as { slot: string; start_time: string | null; session_type: string; title: string | null; planned_duration_s: unknown; planned_tss: unknown; status: string }[])
    .filter((s) => s.session_type !== "rest")
    .map((s) => ({ title: s.title ?? s.session_type, type: s.session_type, startMin: hm(s.start_time) ?? SLOT_MIN[s.slot] ?? 18 * 60 + 30, minutes: Math.round((num(s.planned_duration_s) ?? 2700) / 60), tss: num(s.planned_tss), done: s.status === "done" }));
  if (planned.length) return planned;
  const { data: acts } = await db.from("activities").select("name, sport, start_time, duration_s, tss").eq("local_date", date);
  return ((acts ?? []) as { name: string | null; sport: string; start_time: string; duration_s: unknown; tss: unknown }[]).map((a) => {
    const local = new Date(a.start_time).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone });
    return { title: a.name ?? a.sport, type: a.sport.includes("strength") ? "strength" : "easy", startMin: hm(local) ?? 12 * 60, minutes: Math.round((num(a.duration_s) ?? 0) / 60), tss: num(a.tss), done: true };
  });
}

/** Weight: the latest logged in 30 days, then Garmin's, then Settings. */
export async function currentWeight(db: SupabaseClient, today: string, s: NutritionSettings): Promise<{ kg: number | null; from: string }> {
  const { data } = await db.from("daily_log").select("date, weight_kg").not("weight_kg", "is", null).gte("date", addDays(today, -30)).order("date", { ascending: false }).limit(1);
  const logged = data?.[0] as { date: string; weight_kg: unknown } | undefined;
  if (logged && num(logged.weight_kg)) return { kg: num(logged.weight_kg), from: `logged ${logged.date}` };
  const g = await db.from("daily_health").select("date, weight_kg").not("weight_kg", "is", null).gte("date", addDays(today, -30)).order("date", { ascending: false }).limit(1);
  const gw = !g.error ? (g.data?.[0] as { date: string; weight_kg: unknown } | undefined) : undefined;
  if (gw && num(gw.weight_kg)) return { kg: num(gw.weight_kg), from: `Garmin ${gw.date}` };
  return { kg: s.weightKg, from: s.weightKg ? "Settings" : "not set" };
}

/** Steps and calories for the day (the Sprint 17 columns; empty before migration 0016). */
export async function dayActivity(db: SupabaseClient, date: string): Promise<{ steps: number | null; kcal: number | null }> {
  const r = await db.from("daily_health").select("steps, total_kcal").eq("date", date).maybeSingle();
  if (r.error || !r.data) return { steps: null, kcal: null };
  const d = r.data as { steps: unknown; total_kcal: unknown };
  return { steps: num(d.steps), kcal: num(d.total_kcal) };
}

// ---------- Google Places ----------

export const PLACES_DAILY = Number(process.env.NUTRITION_PLACES_DAILY ?? 40);
const FIELDS = "places.id,places.displayName,places.formattedAddress,places.location,places.priceLevel,places.currentOpeningHours.openNow,places.delivery,places.googleMapsUri";

type GPlace = { id: string; displayName?: { text?: string }; formattedAddress?: string; location?: { latitude: number; longitude: number }; priceLevel?: PriceLevel; currentOpeningHours?: { openNow?: boolean }; delivery?: boolean; googleMapsUri?: string };

export type PlacesResult = { ok: true; places: Place[]; cached: boolean } | { ok: false; reason: "no_key" | "cap" | "error"; message: string };

/** Restaurants for a dish near a location, from the day's cache when there is one. */
export async function findPlaces(db: SupabaseClient, at: { lat: number; lon: number }, query: string, date: string): Promise<PlacesResult> {
  const key = cacheKey(at.lat, at.lon, query, date);
  const hit = await db.from("places_cache").select("result").eq("key", key).maybeSingle();
  if (!hit.error && hit.data) return { ok: true, places: (hit.data as { result: Place[] }).result, cached: true };
  const apiKey = process.env.GOOGLE_MAPS_API_KEY;
  if (!apiKey) return { ok: false, reason: "no_key", message: "Add GOOGLE_MAPS_API_KEY in Vercel (and .env.local) to find places nearby." };
  const { count } = await db.from("places_cache").select("key", { count: "exact", head: true }).eq("date", date);
  if ((count ?? 0) >= PLACES_DAILY) return { ok: false, reason: "cap", message: `Today's ${PLACES_DAILY} restaurant searches are used up; saved places still work.` };
  try {
    const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Goog-Api-Key": apiKey, "X-Goog-FieldMask": FIELDS },
      body: JSON.stringify({ textQuery: query, includedType: "restaurant", maxResultCount: 10, locationBias: { circle: { center: { latitude: at.lat, longitude: at.lon }, radius: 1500 } } }),
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    if (!res.ok) return { ok: false, reason: "error", message: `Google Places ${res.status}: ${(await res.text()).slice(0, 200)}` };
    const j = (await res.json()) as { places?: GPlace[] };
    const places: Place[] = (j.places ?? []).map((p) => ({
      id: p.id,
      name: p.displayName?.text ?? "Restaurant",
      address: p.formattedAddress ?? null,
      lat: p.location?.latitude ?? null,
      lon: p.location?.longitude ?? null,
      priceLevel: p.priceLevel ?? null,
      openNow: p.currentOpeningHours?.openNow ?? null,
      delivery: p.delivery ?? null,
      mapsUrl: p.googleMapsUri ?? null,
      distanceM: p.location ? distanceM(at, { lat: p.location.latitude, lon: p.location.longitude }) : null,
    }));
    await db.from("places_cache").upsert({ key, date, result: places }, { onConflict: "user_id,key" });
    return { ok: true, places, cached: false };
  } catch (e) {
    return { ok: false, reason: "error", message: e instanceof Error ? e.message : String(e) };
  }
}

/** Turns a typed address or place name into coordinates (one Places call, not cached). */
export async function geocode(text: string): Promise<{ lat: number; lon: number; address: string } | null> {
  const apiKey = process.env.GOOGLE_MAPS_API_KEY;
  if (!apiKey) return null;
  const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": apiKey, "X-Goog-FieldMask": "places.formattedAddress,places.location" },
    body: JSON.stringify({ textQuery: text, maxResultCount: 1 }),
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });
  if (!res.ok) return null;
  const p = ((await res.json()) as { places?: GPlace[] }).places?.[0];
  return p?.location ? { lat: p.location.latitude, lon: p.location.longitude, address: p.formattedAddress ?? text } : null;
}
