// Every app Bloomie talks to: what it does here, which keys it needs, where to
// get them, and a test that calls it without changing anything.
import { checkClaude } from "./ai/claude.ts";
import { providers } from "./coach/run.ts";
import { getAccessToken } from "./garmin/client.ts";
import { lthrFor, sportSettings } from "./watch/push.ts";

export type Connection = { id: string; name: string; does: string; keys: string[]; optionalKeys?: string[]; setup: string[]; link?: { href: string; label: string }; settings?: { href: string; label: string }; group: "main" | "extra" };

export const CONNECTIONS: Connection[] = [
  {
    id: "claude", name: "Claude", group: "main", keys: ["ANTHROPIC_API_KEY"], optionalKeys: ["CLAUDE_MONTHLY_BUDGET_USD"],
    does: "The coach (Sonnet) and activity summaries (Haiku). Uses your training and health data to answer.",
    setup: ["Make a key in the Claude Console. It is billed separately from a Claude subscription.", "Set a spending limit there too, as a second lock beside Bloomie's own monthly cap."],
    link: { href: "https://platform.claude.com/settings/keys", label: "Claude Console" },
  },
  {
    id: "garmin", name: "Garmin Connect", group: "main", keys: ["GARMIN_PERSONAL_API_KEY"],
    does: "Activities, sleep, HRV and the rest, every morning. Reading only.",
    setup: ["Garmin Connect on the web → Settings → Personal API Key. The key expires after the time you pick there."],
    link: { href: "https://connect.garmin.com", label: "Garmin Connect" },
  },
  {
    id: "intervals", name: "Watch, through intervals.icu", group: "main", keys: ["INTERVALS_API_KEY"],
    does: "Puts the coming days' workouts on your Garmin watch by itself.",
    setup: ["Make a free intervals.icu account and connect Garmin Connect in its Settings, with upload of planned workouts on.", "Set your threshold heart rate there for running and cycling.", "Copy the API key from the bottom of the same page."],
    link: { href: "https://intervals.icu/settings", label: "intervals.icu settings" },
  },
  {
    id: "google", name: "Google Maps", group: "main", keys: ["GOOGLE_MAPS_API_KEY"],
    does: "Restaurants near you in Nutrition, and addresses as a start for Routes.",
    setup: ["Google Cloud → enable Places API (New) → make a key limited to that API."],
    link: { href: "https://console.cloud.google.com/google/maps-apis/credentials", label: "Google Cloud" }, settings: { href: "/nutrition", label: "Nutrition" },
  },
  {
    id: "resend", name: "Work calendar, through Resend", group: "main", keys: ["RESEND_API_KEY", "CALENDAR_FROM"], optionalKeys: ["RESEND_WEBHOOK_SECRET"],
    does: "Emails each planned session to your work address as a meeting invite.",
    setup: ["You need a domain of your own, verified in Resend.", "CALENDAR_FROM looks like: Bloomie <plan@yourdomain.be>", "RESEND_WEBHOOK_SECRET is only for answers coming back from Outlook."],
    link: { href: "https://resend.com/api-keys", label: "Resend" }, settings: { href: "/settings/calendar", label: "Work calendar" },
  },
  { id: "gemini", name: "Gemini", group: "extra", keys: ["GEMINI_API_KEY"], does: "Takes over from Claude, free. On this tier Google may use what's sent to improve its products.", setup: [], link: { href: "https://aistudio.google.com/apikey", label: "Google AI Studio" } },
  { id: "groq", name: "Groq", group: "extra", keys: ["GROQ_API_KEY"], does: "Second free fallback, for short questions.", setup: [], link: { href: "https://console.groq.com/keys", label: "Groq Console" } },
  { id: "weather", name: "Open-Meteo", group: "extra", keys: [], does: "The forecast for heat-adjusted paces. No key needed.", setup: [], settings: { href: "/settings/system", label: "Training place" } },
  { id: "brouter", name: "BRouter", group: "extra", keys: [], does: "Round trips in Routes. No key needed.", setup: [], settings: { href: "/routes", label: "Routes" } },
];

async function get(url: string, headers: Record<string, string> = {}): Promise<Response> {
  return fetch(url, { headers, signal: AbortSignal.timeout(10_000), cache: "no-store" });
}
async function need(res: Response): Promise<void> {
  if (!res.ok) throw new Error(`${res.status}: ${(await res.text()).replace(/\s+/g, " ").slice(0, 180)}`);
}

/** One sentence on what worked; throws with the reason when it didn't. */
export async function testConnection(id: string): Promise<string> {
  const c = CONNECTIONS.find((x) => x.id === id);
  if (!c) throw new Error("Unknown connection");
  const missing = c.keys.filter((k) => !process.env[k]);
  if (missing.length) throw new Error(`Add ${missing.join(" and ")} first, then restart or redeploy.`);
  switch (id) {
    case "claude": {
      const models = (["coach", "fast"] as const).map((t) => providers({ ...process.env, COACH_PROVIDERS: "claude" }, t)[0].model);
      for (const m of models) await checkClaude(process.env.ANTHROPIC_API_KEY!, m);
      return `The key works for ${models.join(" and ")}. This doesn't check your credit; ask the coach something to be sure.`;
    }
    case "garmin":
      await getAccessToken(process.env.GARMIN_PERSONAL_API_KEY!);
      return "Garmin accepted the key.";
    case "intervals": {
      const s = await sportSettings();
      const run = lthrFor(s, "Run");
      const ride = lthrFor(s, "Ride");
      return `Connected. Threshold heart rate there: running ${run ?? "not set"}, cycling ${ride ?? "not set"}.${run ? "" : " Set it, or runs go to the watch without heart-rate targets."} Whether Garmin is linked can only be seen in intervals.icu.`;
    }
    case "google": {
      const res = await fetch("https://places.googleapis.com/v1/places:searchText", { method: "POST", headers: { "content-type": "application/json", "X-Goog-Api-Key": process.env.GOOGLE_MAPS_API_KEY!, "X-Goog-FieldMask": "places.id" }, body: JSON.stringify({ textQuery: "Leuven station", maxResultCount: 1 }), signal: AbortSignal.timeout(10_000), cache: "no-store" });
      await need(res);
      return "Places search works.";
    }
    case "resend": {
      const res = await get("https://api.resend.com/domains", { authorization: `Bearer ${process.env.RESEND_API_KEY}` });
      if (res.status === 401 && /restricted/i.test(await res.clone().text())) return "The key works for sending only, which is enough. Use Send or update invites now to check the domain.";
      await need(res);
      const d = ((await res.json()) as { data?: { name: string; status: string }[] }).data ?? [];
      return d.length ? `Connected. Domains: ${d.map((x) => `${x.name} (${x.status})`).join(", ")}.` : "The key works, but no domain is set up in Resend yet.";
    }
    case "gemini":
      await need(await get("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", { "x-goog-api-key": process.env.GEMINI_API_KEY! }));
      return "Google accepted the key.";
    case "groq":
      await need(await get("https://api.groq.com/openai/v1/models", { authorization: `Bearer ${process.env.GROQ_API_KEY}` }));
      return "Groq accepted the key.";
    case "weather":
      await need(await get("https://api.open-meteo.com/v1/forecast?latitude=50.88&longitude=4.7&hourly=temperature_2m&forecast_days=1"));
      return "The forecast answers.";
    default:
      await need(await get(`${process.env.BROUTER_URL?.replace(/\/$/, "") || "https://brouter.de/brouter"}?lonlats=4.70,50.88|4.72,50.89&profile=trekking&alternativeidx=0&format=geojson`));
      return "The router answers.";
  }
}
