// Nutrition (Sprint 18): what to eat or order today, from the training.
// Targets and timing, 2–3 options for lunch and dinner with good / okay /
// poor, places nearby within budget, and one tap to log each meal.
import Link from "next/link";
import { createClient } from "@/lib/supabase/server.ts";
import { addDays, todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { fmtDayLong } from "@/engine/shared/format.ts";
import { nutritionDay } from "@/lib/data/nutrition-day.ts";
import { findPlaces, locationsOf, PLACES_DAILY } from "@/lib/nutrition.ts";
import { DAY_LABEL } from "@/engine/nutrition/targets.ts";
import { clock, SLOT_LABEL } from "@/engine/nutrition/timing.ts";
import { AVOID_LABEL, dishByKey, kcalOf, type Meal } from "@/engine/nutrition/dishes.ts";
import { deliveryLinks, LEVEL_SIGN, rankPlaces } from "@/engine/nutrition/places.ts";
import type { Rated } from "@/engine/nutrition/rate.ts";
import { HereButton } from "@/components/nutrition/HereButton.tsx";
import { addLocation, forgetPlace, logMeal, removeLocation, saveNutrition, savePlace, setHere, undoMeal } from "./actions.ts";

export const dynamic = "force-dynamic";

const RATING_LABEL = { good: "Good", okay: "Okay", poor: "Poor" } as const;
const ERRORS: Record<string, string> = {
  address: "Type an address or a place name.",
  geocode: "Couldn't find that place. Try a fuller address (needs GOOGLE_MAPS_API_KEY).",
  here: "Your location didn't come through.",
};

export default async function NutritionPage({ searchParams }: { searchParams: Promise<{ date?: string; find?: string; meal?: string; at?: string; logged?: string; saved?: string; error?: string }> }) {
  const q = await searchParams;
  const today = todayIso(TIME_ZONE);
  const date = q.date && /^\d{4}-\d{2}-\d{2}$/.test(q.date) ? q.date : today;
  const db = await createClient();
  const d = await nutritionDay(db, date, today, TIME_ZONE);
  const t = d.targets;
  const locs = locationsOf(d.settings);
  const at = locs.find((l) => l.key === q.at) ?? locs[0] ?? null;
  const findDish = q.find ? dishByKey(q.find) : null;
  const findMeal: Meal = q.meal === "dinner" ? "dinner" : "lunch";
  const places = findDish && at ? await findPlaces(db, at, findDish.search, today) : null;
  const saved = await db.from("saved_places").select("place_id, name, address, dishes, usual_price, times_used").order("times_used", { ascending: false }).limit(8);
  const savedPlaces = saved.error ? [] : ((saved.data ?? []) as { place_id: string; name: string; address: string | null; dishes: string[]; usual_price: number | null; times_used: number }[]);
  const loggedSlots = new Set(d.logs.map((l) => l.slot));
  const findHref = (key: string, meal: Meal, loc?: string) => `/nutrition?${new URLSearchParams({ ...(date !== today ? { date } : {}), find: key, meal, ...(loc ?? at?.key ? { at: loc ?? at!.key } : {}) }).toString()}#near`;

  return (
    <main>
      <div className="page-head">
        <div>
          <h1>Nutrition</h1>
          <p className="muted sub">
            {fmtDayLong(date)}: <strong>{DAY_LABEL[t.kind]}</strong> ({t.why}).{t.tomorrowKind === "hard" ? " Tomorrow is long or hard, so dinner tops up." : ""}
          </p>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <Link className="button quiet" href={`/nutrition?date=${addDays(date, -1)}`}>Previous day</Link>
          {date < addDays(today, 7) ? <Link className="button quiet" href={`/nutrition?date=${addDays(date, 1)}`}>Next day</Link> : null}
        </div>
      </div>
      {q.error && ERRORS[q.error] ? <p className="notice warn" role="alert">{ERRORS[q.error]}</p> : null}
      {q.logged ? <p className="saved" role="status">Logged.</p> : null}
      {q.saved ? <p className="saved" role="status">Saved.</p> : null}
      {d.weight.assumed ? <p className="notice">No body weight yet, so targets assume {d.weight.kg} kg. Add yours under <a href="#settings">Settings</a> below or in the morning check-in.</p> : null}
      {d.energy?.flag ? (
        <section className="insight sev2" style={{ marginBottom: 16 }}>
          <strong>You may not be eating enough for your training.</strong> {d.energy.detail} Add a snack and a bigger carb portion on training days for a week, then check again. If it continues, talk to a doctor or sports dietitian.
        </section>
      ) : null}

      <section className="panel" aria-label="Targets">
        <div className="chart-head"><h3>Today's targets</h3><span className="small muted">For {d.weight.kg} kg ({d.weight.from})</span></div>
        <div className="tiles">
          <div className="stat"><div className="k">Carbs</div><div className="v">{t.carbs.g}<small>g</small></div><div className="small muted">{t.carbs.perKg} g/kg (range {t.carbs.low}–{t.carbs.high} g)</div></div>
          <div className="stat"><div className="k">Protein</div><div className="v">{t.protein.g}<small>g</small></div><div className="small muted">About {t.protein.perMeal} g over 4 meals</div></div>
          <div className="stat"><div className="k">Fat</div><div className="v">{t.fat.g}<small>g</small></div><div className="small muted">About 1 g/kg</div></div>
          <div className="stat"><div className="k">Energy</div><div className="v">{t.kcal.toLocaleString("en-GB")}<small>kcal</small></div><div className="small muted">{t.garminKcal ? `Garmin: ${t.garminKcal.toLocaleString("en-GB")} burned` : "From the targets"}</div></div>
          <div className="stat"><div className="k">Fluids</div><div className="v">{t.fluidsL}<small>L</small></div><div className="small muted">{t.heat ? `Warm (${Math.round(d.tempC ?? 0)} °C): more during` : "Plus to thirst"}</div></div>
        </div>
        <p className="small muted" style={{ margin: "10px 0 0" }}>Carbs follow the day's training (3–5 g/kg easy, 5–7 moderate, 6–10 long or hard); Garmin's calories are only a cross-check. Starting values from sport-nutrition guidelines, not a dietitian's plan.</p>
      </section>

      <h2>When</h2>
      <section className="panel">
        <ul className="timing">
          {d.schedule.map((s, i) => (
            <li key={i} className={`tm-${s.slot}`}>
              <span className="tm-time">{clock(s.atMin)}</span>
              <span><strong>{s.title}</strong> <span className="small muted">{s.detail}</span></span>
            </li>
          ))}
        </ul>
      </section>

      {(["lunch", "dinner"] as Meal[]).map((meal) => {
        const m = d.meals[meal];
        const budget = meal === "lunch" ? d.settings.lunchMax : d.settings.dinnerMax;
        return (
          <div key={meal}>
            <h2>{meal === "lunch" ? "Lunch" : "Dinner"} <span className="small muted">up to €{budget}</span></h2>
            <div className="dish-grid">
              {m.options.map((r) => <DishCard key={r.dish.key} r={r} href={findHref(r.dish.key, meal)} />)}
            </div>
            {m.avoid ? <p className="small muted" style={{ marginTop: 8 }}><span className="rate r-poor">Poor today</span> {m.avoid.dish.name}: {m.avoid.why.toLowerCase()}.</p> : null}
            <LogRow date={date} slot={meal} done={loggedSlots.has(meal)} options={m.options} />
          </div>
        );
      })}

      <h2 id="near">Near me</h2>
      <section className="panel">
        <div className="row" style={{ gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
          {locs.map((l) => (
            <Link key={l.key} className={`chip-link${at?.key === l.key ? " on" : ""}`} href={findDish ? findHref(findDish.key, findMeal, l.key) : `/nutrition?at=${l.key}#near`}>{l.name}</Link>
          ))}
          <HereButton action={setHere} date={date} find={findDish?.key} meal={findMeal} />
        </div>
        {!locs.length ? <p className="small muted">Add the office and home under <a href="#settings">Settings</a>, or use where you are.</p> : null}
        {findDish && at ? (
          <>
            <p className="small" style={{ marginTop: 0 }}>
              <strong>{findDish.name}</strong> near {at.name}, {findMeal} up to €{findMeal === "lunch" ? d.settings.lunchMax : d.settings.dinnerMax}:{" "}
              {deliveryLinks(findDish.search, d.settings.country).map((x, i) => (
                <span key={x.app}>{i ? " · " : ""}<a href={x.url} target="_blank" rel="noopener noreferrer">{x.app}</a></span>
              ))}
            </p>
            {places && !places.ok ? <p className="notice">{places.message}</p> : null}
            {places && places.ok ? (
              <ul className="places">
                {rankPlaces(places.places, findMeal === "lunch" ? d.settings.lunchMax : d.settings.dinnerMax).slice(0, 6).map((p) => (
                  <li key={p.id}>
                    <div>
                      <strong>{p.mapsUrl ? <a href={p.mapsUrl} target="_blank" rel="noopener noreferrer">{p.name}</a> : p.name}</strong>{" "}
                      <span className="small muted">
                        {p.priceLevel ? LEVEL_SIGN[p.priceLevel] : ""}
                        {p.fit === "maybe" ? " · price unclear" : ""}
                        {p.openNow === true ? " · open now" : p.openNow === false ? " · closed now" : ""}
                        {p.delivery ? " · delivers" : ""}
                        {p.distanceM !== null ? ` · ${p.distanceM < 1000 ? `${Math.round(p.distanceM / 10) * 10} m` : `${(p.distanceM / 1000).toFixed(1)} km`}` : ""}
                      </span>
                      {p.address ? <div className="small muted">{p.address}</div> : null}
                    </div>
                    <div className="row" style={{ gap: 6 }}>
                      <form action={logMeal}>
                        <input type="hidden" name="date" value={date} /><input type="hidden" name="slot" value={findMeal} /><input type="hidden" name="choice" value="suggested" />
                        <input type="hidden" name="dish_key" value={findDish.key} /><input type="hidden" name="place_id" value={p.id} /><input type="hidden" name="place_name" value={p.name} />
                        <button type="submit" className="quiet small-btn">Ate here</button>
                      </form>
                      <form action={savePlace}>
                        <input type="hidden" name="date" value={date} /><input type="hidden" name="place_id" value={p.id} /><input type="hidden" name="name" value={p.name} />
                        <input type="hidden" name="address" value={p.address ?? ""} /><input type="hidden" name="lat" value={p.lat ?? ""} /><input type="hidden" name="lon" value={p.lon ?? ""} />
                        <input type="hidden" name="price_level" value={p.priceLevel ?? ""} /><input type="hidden" name="dish_key" value={findDish.key} />
                        <button type="submit" className="quiet small-btn">Save place</button>
                      </form>
                    </div>
                  </li>
                ))}
              </ul>
            ) : null}
            {places?.ok && !places.places.length ? <p className="small muted">Nothing found nearby for that; try another option or the delivery apps.</p> : null}
            <p className="small muted" style={{ marginBottom: 0 }}>Budget is checked from Google's price level, so prices are estimates. {places?.ok && places.cached ? "From today's saved search." : `Up to ${PLACES_DAILY} searches a day.`}</p>
          </>
        ) : (
          <p className="small muted" style={{ margin: 0 }}>Pick <em>Find near me</em> on any option above.</p>
        )}
        {savedPlaces.length ? (
          <>
            <h3 style={{ marginTop: 16 }}>Your places</h3>
            <ul className="plain small">
              {savedPlaces.map((p) => (
                <li key={p.place_id}>
                  <strong>{p.name}</strong>{p.dishes.length ? `: ${p.dishes.map((k) => dishByKey(k)?.name ?? k).join(", ")}` : ""}{p.times_used ? ` · ${p.times_used}×` : ""}
                  <form action={forgetPlace} style={{ display: "inline" }}><input type="hidden" name="place_id" value={p.place_id} /> <button type="submit" className="linkish">forget</button></form>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </section>

      <h2>Log</h2>
      <section className="panel">
        <LogRow date={date} slot="breakfast" done={loggedSlots.has("breakfast")} />
        <LogRow date={date} slot="snack" done={loggedSlots.has("snack")} />
        {d.sessions.some((s) => s.minutes >= 75) ? (
          <form action={logMeal} className="row" style={{ gap: 8, marginTop: 8 }}>
            <input type="hidden" name="date" value={date} /><input type="hidden" name="slot" value="during" /><input type="hidden" name="choice" value="other" />
            <label htmlFor="carbs-during" className="small" style={{ margin: 0 }}>Carbs during the session (g)</label>
            <input id="carbs-during" name="carbs_g" inputMode="numeric" style={{ width: 90 }} />
            <button type="submit" className="quiet small-btn">Log</button>
          </form>
        ) : null}
        {d.logs.length ? (
          <ul className="plain small" style={{ marginTop: 12 }}>
            {d.logs.map((l) => (
              <li key={l.id}>
                {SLOT_LABEL[l.slot as keyof typeof SLOT_LABEL] ?? l.slot}: {l.choice === "skipped" ? "skipped" : l.choice === "other" ? (l.carbs_g ? `${l.carbs_g} g carbs` : "something else") : dishByKey(l.dish_key ?? "")?.name ?? "the suggestion"}
                {l.place_name ? ` at ${l.place_name}` : ""}
                <form action={undoMeal} style={{ display: "inline" }}><input type="hidden" name="id" value={l.id} /><input type="hidden" name="date" value={date} /> <button type="submit" className="linkish">undo</button></form>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <h2 id="settings">Settings</h2>
      <details className="panel" open={d.weight.assumed || !locs.length}>
        <summary>Weight, budgets, places and foods to avoid</summary>
        <form action={saveNutrition} className="form-grid" style={{ marginTop: 12 }}>
          <div className="field"><label htmlFor="n-w">Body weight, kg (if not logged)</label><input id="n-w" name="weight" inputMode="decimal" defaultValue={d.settings.weightKg ?? ""} /></div>
          <div className="field"><label htmlFor="n-l">Lunch up to, €</label><input id="n-l" name="lunch_max" inputMode="decimal" defaultValue={d.settings.lunchMax} /></div>
          <div className="field"><label htmlFor="n-d">Dinner up to, €</label><input id="n-d" name="dinner_max" inputMode="decimal" defaultValue={d.settings.dinnerMax} /></div>
          <div className="field">
            <label htmlFor="n-c">Delivery apps for</label>
            <select id="n-c" name="country" defaultValue={d.settings.country}><option value="be">Belgium</option><option value="uk">United Kingdom</option></select>
          </div>
          <fieldset className="field" style={{ border: 0, padding: 0 }}>
            <legend className="small muted">Leave out</legend>
            {Object.entries(AVOID_LABEL).map(([k, label]) => (
              <label key={k} className="small" style={{ display: "inline-block", marginRight: 12 }}><input type="checkbox" name="avoid" value={k} defaultChecked={d.settings.avoid.includes(k as never)} style={{ width: "auto" }} /> {label}</label>
            ))}
          </fieldset>
          <div><button type="submit">Save</button></div>
        </form>
        <h3 style={{ marginTop: 18 }}>Places</h3>
        <ul className="plain small">
          {d.settings.locations.map((l) => (
            <li key={l.key}><strong>{l.name}</strong> {l.address ? <span className="muted">{l.address}</span> : null}
              <form action={removeLocation} style={{ display: "inline" }}><input type="hidden" name="key" value={l.key} /> <button type="submit" className="linkish">remove</button></form>
            </li>
          ))}
        </ul>
        <form action={addLocation} className="form-grid">
          <div className="field"><label htmlFor="loc-n">Name</label><input id="loc-n" name="name" placeholder="Office" /></div>
          <div className="field"><label htmlFor="loc-a">Address or place</label><input id="loc-a" name="address" placeholder="Street, city" /></div>
          <div><button type="submit" className="quiet">Add place</button></div>
        </form>
      </details>
    </main>
  );
}

function DishCard({ r, href }: { r: Rated; href: string }) {
  return (
    <section className="panel dish">
      <div className="chart-head"><h3>{r.dish.name}</h3><span className={`rate r-${r.rating}`}>{RATING_LABEL[r.rating]}</span></div>
      <p className="small" style={{ margin: "4px 0" }}>{r.why}.</p>
      <p className="small muted" style={{ margin: "0 0 8px" }}>~{r.dish.carbs} g carbs · {r.dish.protein} g protein · {r.dish.fat} g fat · {Math.round(kcalOf(r.dish) / 10) * 10} kcal · about €{r.dish.price}</p>
      <Link className="button quiet small-btn" href={href}>Find near me</Link>
    </section>
  );
}

function LogRow({ date, slot, done, options = [] }: { date: string; slot: string; done: boolean; options?: Rated[] }) {
  if (done) return <p className="small muted" style={{ margin: "8px 0" }}>{SLOT_LABEL[slot as keyof typeof SLOT_LABEL]} logged.</p>;
  return (
    <form action={logMeal} className="row log-row" style={{ gap: 6, margin: "8px 0", flexWrap: "wrap" }}>
      <input type="hidden" name="date" value={date} />
      <input type="hidden" name="slot" value={slot} />
      <span className="small">{SLOT_LABEL[slot as keyof typeof SLOT_LABEL]}:</span>
      {options.length ? (
        <>
          <select name="dish_key" aria-label="Which option" defaultValue={options[0].dish.key} style={{ width: "auto" }}>
            {options.map((o) => <option key={o.dish.key} value={o.dish.key}>{o.dish.name}</option>)}
          </select>
          <button type="submit" name="choice" value="suggested" className="quiet small-btn">Ate this</button>
        </>
      ) : (
        <button type="submit" name="choice" value="suggested" className="quiet small-btn">Ate as planned</button>
      )}
      <button type="submit" name="choice" value="other" className="quiet small-btn">Something else</button>
      <button type="submit" name="choice" value="skipped" className="quiet small-btn">Skipped</button>
    </form>
  );
}
