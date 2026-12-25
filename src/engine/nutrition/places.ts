// Sprint 18: restaurants near a place. Google Places gives a price level, not
// menu prices, so the budget check is approximate; Deliveroo and Uber Eats
// have no public menu API (and scraping breaks their terms), so Bloomie links
// to their search instead of reading them.

export type PriceLevel = "PRICE_LEVEL_FREE" | "PRICE_LEVEL_INEXPENSIVE" | "PRICE_LEVEL_MODERATE" | "PRICE_LEVEL_EXPENSIVE" | "PRICE_LEVEL_VERY_EXPENSIVE" | "PRICE_LEVEL_UNSPECIFIED";

export type Place = {
  id: string;
  name: string;
  address: string | null;
  lat: number | null;
  lon: number | null;
  priceLevel: PriceLevel | null;
  openNow: boolean | null;
  delivery: boolean | null;
  mapsUrl: string | null;
  distanceM: number | null;
};

/** Typical main-course spend per price level in Belgium and the UK, €. */
export const LEVEL_EUR: Record<PriceLevel, [number, number] | null> = {
  PRICE_LEVEL_FREE: [0, 0],
  PRICE_LEVEL_INEXPENSIVE: [5, 15],
  PRICE_LEVEL_MODERATE: [15, 30],
  PRICE_LEVEL_EXPENSIVE: [30, 50],
  PRICE_LEVEL_VERY_EXPENSIVE: [50, 120],
  PRICE_LEVEL_UNSPECIFIED: null,
};
export const LEVEL_SIGN: Record<PriceLevel, string> = {
  PRICE_LEVEL_FREE: "free",
  PRICE_LEVEL_INEXPENSIVE: "€",
  PRICE_LEVEL_MODERATE: "€€",
  PRICE_LEVEL_EXPENSIVE: "€€€",
  PRICE_LEVEL_VERY_EXPENSIVE: "€€€€",
  PRICE_LEVEL_UNSPECIFIED: "",
};

/** yes: the whole range fits; maybe: unknown, or the cheap end fits; no: even the cheap end is over. */
export function fitsBudget(level: PriceLevel | null, budget: number): "yes" | "maybe" | "no" {
  const r = level ? LEVEL_EUR[level] : null;
  if (!r) return "maybe";
  if (r[1] <= budget) return "yes";
  return r[0] <= budget ? "maybe" : "no";
}

/** Metres between two points (haversine). */
export function distanceM(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const R = 6371000;
  const rad = (x: number) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

/** In budget first, then open now, then nearest. Places over budget are left out. */
export function rankPlaces(places: Place[], budget: number): (Place & { fit: "yes" | "maybe" })[] {
  return places
    .map((p) => ({ ...p, fit: fitsBudget(p.priceLevel, budget) }))
    .filter((p): p is Place & { fit: "yes" | "maybe" } => p.fit !== "no")
    .sort((a, b) => (a.fit === b.fit ? 0 : a.fit === "yes" ? -1 : 1) || (a.openNow === b.openNow ? 0 : a.openNow ? -1 : 1) || (a.distanceM ?? 1e9) - (b.distanceM ?? 1e9));
}

/** Delivery apps' own search for the dish: Uber Eats takes a query; Deliveroo opens on its home page for your area. */
export function deliveryLinks(search: string, country: "be" | "uk") {
  return [
    { app: "Uber Eats", url: `https://www.ubereats.com/search?q=${encodeURIComponent(search)}` },
    { app: "Deliveroo", url: country === "uk" ? "https://deliveroo.co.uk/" : "https://deliveroo.be/en/" },
  ];
}

/** Cache key for one search: the place rounded to ~100 m, the query, the day. */
export const cacheKey = (lat: number, lon: number, query: string, date: string) => `${lat.toFixed(3)},${lon.toFixed(3)}|${query.toLowerCase().trim()}|${date}`;
