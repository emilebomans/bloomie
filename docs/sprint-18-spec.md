# Sprint 18: Nutrition

Built Dec 21, 2026. Step 3 of the navigation plan: what to eat or order each day from the training, for busy work months without cooking. The Nutrition tab is live in the menu.

## What it works from

The day's planned sessions (or what was done, if nothing was planned) with their start times, tomorrow's sessions, body weight (latest logged in 30 days, then Garmin's, then Settings; 70 kg assumed and flagged if none), steps and Garmin's calories (Sprint 17 columns), and the temperature at the training hour. Garmin's calories are only a cross-check.

## Targets (`src/engine/nutrition/targets.ts`)

| Day | When | Carbs, g/kg (aim) |
| --- | --- | --- |
| Rest | no training | 3–5 (3.5) |
| Easy | under 60 min and 50 TSS | 3–5 (4.5) |
| Moderate | 60 min+ or 50 TSS+ | 5–7 (6) |
| Long or hard | threshold, hard, long or race, 90 min+ or 100 TSS+ | 6–10 (7.5; 9 from 150 min) |

+0.5 g/kg for 15,000+ steps and the day before a long or hard day. Protein 1.6 g/kg over 4 meals, fat about 1 g/kg, fluids 35 ml/kg plus 0.6 L each training hour (+0.25 L/h from 22 °C). Carbs during: none under 75 min, 30–60 g/h, 60–90 g/h past 2.5 h. Sources: Thomas, Erdman & Burke 2016 (ACSM/AND/DC); Jeukendrup 2014; Jäger et al. 2017 (ISSN). Starting values, not a dietitian's plan.

## Timing (`timing.ts`)

Breakfast, before each session (30–40 g quick carbs before an early one; a carb meal 2–3 h or a snack 30–60 min before a later one), during (sessions of 75 min+), after (hard or long, or another session within 8 h: 1–1.2 g/kg carbs and 0.3 g/kg protein within an hour), lunch, snack, dinner (carb-rich before a long or hard tomorrow, lighter carbs on rest days) and slow protein before bed on big days. Meals move out of a session's way; a meal within 90 min after a session becomes the recovery meal, and a snack next to a "before" item isn't doubled.

## Meal options (`dishes.ts`, `rate.ts`)

33 dishes you can order in Belgium or London, with rough macros and a typical price (estimates). Each is rated for today:

- **Poor:** heavy or 30 g+ fat within 3 h of a session; on a big day under 0.85 g/kg carbs; on a rest day 110 g+ carbs or 40 g+ fat.
- **Good:** big day 1.2 g/kg carbs and 25 g protein; rest day 30 g+ protein, ≤90 g carbs, ≤25 g fat; easy or moderate day balanced (25 g protein, 60 g carbs, ≤30 g fat).
- **Okay:** the rest, or under 20 g protein, or rich.

Lunch (up to €15) and dinner (up to €30) each get up to 3 options: in budget, not rated poor, different cuisines, nothing you leave out (fish, meat, pork, dairy, gluten, spicy), and dinner skips lunch's dishes. Plus one popular choice that is poor today, with why. Dishes you ate from the suggestions rank higher (+0.3 a time, up to +0.9).

## Near me (`src/lib/nutrition.ts`, `places.ts`)

- Your places (office, home…) are typed once and located through Google; "Use where I am" takes the phone's location by a form post (never in the address) and keeps it 3 hours.
- *Find near me* on an option searches Google Places (New) Text Search for that dish within ~1.5 km: name, address, price level, open now, delivery, Maps link, distance. Over-budget places (by price level: € ≈ up to €15, €€ ≈ €15–30) are left out; in budget and open first, then nearest.
- Answers are cached per place (~100 m), dish and day, and capped at `NUTRITION_PLACES_DAILY` (40) searches a day.
- Delivery: Uber Eats opens its search for the dish; Deliveroo opens on its home page for Belgium or the UK. Neither has a public menu API and scraping breaks their terms, so menus and exact prices aren't read.
- *Ate here* logs the meal there; *Save place* keeps a place with its dishes, counted each time you eat there.

## Logging and learning

One tap per meal (ate this / something else / skipped), carbs taken during sessions of 75 min+, undo. **Low energy:** weight down 0.8 kg+ over two weeks while fitness rises 2+ and HRV is low on 3 of the last 7 days → a prompt to eat more (and to see a doctor or sports dietitian if it continues).

## Links

- **Overview:** a Fuel card with today's carbs, protein and fluids and the next meal with its top option.
- **Calendar:** ⛽ on coming long or hard days, opening that day's Nutrition.
- **Coach:** `get_nutrition` (targets, schedule, rated options, logs, places; with a location and a dish, restaurants nearby), so "what do I order tonight near the office?" works.

## Data

Migration 0017: `meal_logs`, `saved_places`, `places_cache` (RLS "own rows"). Settings (weight, budgets, foods to leave out, country, places) under `settings.key = 'nutrition'`. Env: `GOOGLE_MAPS_API_KEY` (Places API (New)), optional `NUTRITION_PLACES_DAILY`.

## Not done

Photo rating of meals, carbs during sessions from the watch, menu prices from delivery apps.

## Tests

`src/engine/sprint18.test.ts`: day types, targets and their adjustments, carbs during, timing (around a long midday run, around an evening session), ratings, options (budget, cuisines, foods to leave out, no repeats), learning, dish sanity, low energy, restaurant ranking and budget, distance and cache keys. 264 tests, 261 pass and 3 replay tests skip.
