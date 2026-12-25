"use server";
// Sprint 18: Nutrition actions: log a meal, save a place, settings and locations.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server.ts";
import { emitEvent } from "@/lib/data/events.ts";
import { geocode, getNutritionSettings, saveNutritionSettings, type NutLocation } from "@/lib/nutrition.ts";
import { AVOID_LABEL, type Avoid } from "@/engine/nutrition/dishes.ts";

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const SLOTS = ["breakfast", "lunch", "snack", "dinner", "during"];
const str = (f: FormData, k: string, max = 200) => String(f.get(k) ?? "").trim().slice(0, max);
const dec = (f: FormData, k: string) => {
  const v = Number(str(f, k).replace(",", "."));
  return str(f, k) !== "" && Number.isFinite(v) ? v : null;
};
function back(date: string, extra = "") {
  revalidatePath("/nutrition");
  revalidatePath("/");
  redirect(`/nutrition${date ? `?date=${date}` : ""}${extra ? `${date ? "&" : "?"}${extra}` : ""}`);
}

export async function logMeal(f: FormData) {
  const date = str(f, "date", 10);
  const slot = str(f, "slot", 12);
  const choice = str(f, "choice", 12);
  if (!ISO.test(date) || !SLOTS.includes(slot) || !["suggested", "other", "skipped"].includes(choice)) throw new Error("Bad meal log");
  const db = await createClient();
  const carbs = dec(f, "carbs_g");
  const row = {
    date,
    slot,
    choice,
    // Only a picked dish teaches the suggestions anything.
    dish_key: choice === "suggested" ? str(f, "dish_key", 40) || null : null,
    place_id: str(f, "place_id", 200) || null,
    place_name: str(f, "place_name", 120) || null,
    carbs_g: carbs === null ? null : Math.max(0, Math.min(600, carbs)),
    note: str(f, "note", 500) || null,
  };
  const { error } = await db.from("meal_logs").insert(row);
  if (error) throw new Error(`Meal log: ${error.message}`);
  if (row.place_id && choice === "suggested") {
    const { data } = await db.from("saved_places").select("dishes, times_used").eq("place_id", row.place_id).maybeSingle();
    if (data) {
      const d = data as { dishes: string[]; times_used: number };
      await db.from("saved_places").update({ times_used: d.times_used + 1, last_used: date, dishes: row.dish_key && !d.dishes.includes(row.dish_key) ? [...d.dishes, row.dish_key] : d.dishes }).eq("place_id", row.place_id);
    }
  }
  await emitEvent(db, { type: "meal.logged", source: "you", entity: "meal", payload: { slot, choice, dish: row.dish_key } });
  back(date, `logged=${slot}`);
}

export async function undoMeal(f: FormData) {
  const db = await createClient();
  const { error } = await db.from("meal_logs").delete().eq("id", Number(str(f, "id", 20)));
  if (error) throw new Error(error.message);
  back(str(f, "date", 10));
}

export async function savePlace(f: FormData) {
  const db = await createClient();
  const dish = str(f, "dish_key", 40);
  const price = dec(f, "price");
  const { error } = await db.from("saved_places").upsert(
    { place_id: str(f, "place_id", 200), name: str(f, "name", 120), address: str(f, "address", 300) || null, lat: dec(f, "lat"), lon: dec(f, "lon"), price_level: str(f, "price_level", 40) || null, dishes: dish ? [dish] : [], usual_price: price },
    { onConflict: "user_id,place_id" },
  );
  if (error) throw new Error(`Save place: ${error.message}`);
  back(str(f, "date", 10), "saved=place");
}

export async function forgetPlace(f: FormData) {
  const db = await createClient();
  await db.from("saved_places").delete().eq("place_id", str(f, "place_id", 200));
  back("");
}

export async function saveNutrition(f: FormData) {
  const db = await createClient();
  const s = await getNutritionSettings(db);
  const w = dec(f, "weight");
  const lunch = dec(f, "lunch_max");
  const dinner = dec(f, "dinner_max");
  const avoid = f.getAll("avoid").map(String).filter((x): x is Avoid => x in AVOID_LABEL);
  await saveNutritionSettings(db, {
    ...s,
    weightKg: w !== null && w >= 30 && w <= 200 ? Math.round(w * 10) / 10 : s.weightKg,
    lunchMax: lunch !== null && lunch >= 5 && lunch <= 100 ? lunch : s.lunchMax,
    dinnerMax: dinner !== null && dinner >= 5 && dinner <= 150 ? dinner : s.dinnerMax,
    avoid,
    country: str(f, "country", 2) === "uk" ? "uk" : "be",
  });
  back("", "saved=settings");
}

export async function addLocation(f: FormData) {
  const name = str(f, "name", 40) || "Place";
  const address = str(f, "address", 200);
  if (!address) back("", "error=address");
  const g = await geocode(address);
  if (!g) back("", "error=geocode");
  const db = await createClient();
  const s = await getNutritionSettings(db);
  const loc: NutLocation = { key: `loc${Date.now().toString(36)}`, name, lat: g!.lat, lon: g!.lon, address: g!.address };
  await saveNutritionSettings(db, { ...s, locations: [...s.locations.filter((l) => l.name.toLowerCase() !== name.toLowerCase()), loc].slice(0, 8) });
  back("", "saved=location");
}

export async function removeLocation(f: FormData) {
  const db = await createClient();
  const s = await getNutritionSettings(db);
  await saveNutritionSettings(db, { ...s, locations: s.locations.filter((l) => l.key !== str(f, "key", 40)) });
  back("");
}

/** "Here" from the phone's location, kept for 3 hours. Sent by a form post, never in the address. */
export async function setHere(f: FormData) {
  const lat = dec(f, "lat");
  const lon = dec(f, "lon");
  if (lat === null || lon === null || Math.abs(lat) > 90 || Math.abs(lon) > 180) back("", "error=here");
  const db = await createClient();
  const s = await getNutritionSettings(db);
  await saveNutritionSettings(db, { ...s, here: { key: "here", name: "Here", lat: Math.round(lat! * 1e4) / 1e4, lon: Math.round(lon! * 1e4) / 1e4, at: new Date().toISOString() } });
  back(str(f, "date", 10), `at=here${str(f, "find", 40) ? `&find=${str(f, "find", 40)}&meal=${str(f, "meal", 10)}` : ""}`);
}
