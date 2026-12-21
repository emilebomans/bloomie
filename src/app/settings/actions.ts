"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server.ts";
import { emitEvent } from "@/lib/data/events.ts";
import { FLAGS, setFlag, type FlagName } from "@/lib/data/settings.ts";
import { rescoreAll } from "@/lib/data/load.ts";
import { todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { missingSummaries, refreshSummary } from "@/lib/summaries.ts";
import { hashToken, newToken } from "@/lib/mcp.ts";

function paceToSeconds(v: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(v.trim());
  if (!m) return null;
  const s = Number(m[1]) * 60 + Number(m[2]);
  return s >= 150 && s <= 600 ? s : null;
}
const intIn = (v: FormDataEntryValue | null, lo: number, hi: number) => {
  const n = Number(v);
  return v !== null && v !== "" && Number.isInteger(n) && n >= lo && n <= hi ? n : null;
};

/** Adds a new zones row from today. Old rows stay, so past TSS keeps its thresholds. */
export async function saveZones(formData: FormData) {
  const lthr = intIn(formData.get("lthr"), 100, 220);
  const resting = intIn(formData.get("resting_hr"), 25, 100);
  if (!lthr || !resting) redirect("/settings?error=zones");
  const db = await createClient();
  const { error } = await db.from("zones").upsert(
    {
      valid_from: todayIso(TIME_ZONE),
      lthr,
      resting_hr: resting,
      max_hr: intIn(formData.get("max_hr"), 120, 230),
      lt1_hr: intIn(formData.get("lt1_hr"), 80, 220),
      threshold_pace_s_per_km: paceToSeconds(String(formData.get("threshold_pace") ?? "")),
      notes: String(formData.get("notes") ?? "").trim() || null,
    },
    { onConflict: "user_id,valid_from" },
  );
  if (error) throw new Error(`Could not save zones: ${error.message}`);
  await emitEvent(db, { type: "zones.saved", source: "you", entity: "zones", entityId: todayIso(TIME_ZONE), payload: { lthr, resting_hr: resting } });
  revalidatePath("/settings");
  redirect("/settings?saved=zones");
}

export async function addShoe(formData: FormData) {
  const name = String(formData.get("name") ?? "").trim().slice(0, 80);
  const startKm = Number(String(formData.get("start_km") ?? "0").replace(",", ".")) || 0;
  if (!name) redirect("/settings?error=shoe");
  const db = await createClient();
  const { error } = await db.from("shoes").insert({ name, start_km: Math.max(0, startKm) });
  if (error) throw new Error(`Could not add shoes: ${error.message}`);
  await emitEvent(db, { type: "shoe.added", source: "you", entity: "shoe", payload: { name } });
  revalidatePath("/settings");
  redirect("/settings?saved=shoes");
}

export async function toggleShoe(formData: FormData) {
  const id = Number(formData.get("id"));
  const retired = formData.get("retired") === "true";
  const db = await createClient();
  const { error } = await db.from("shoes").update({ retired: !retired }).eq("id", id);
  if (error) throw new Error(`Could not update shoes: ${error.message}`);
  await emitEvent(db, { type: retired ? "shoe.unretired" : "shoe.retired", source: "you", entity: "shoe", entityId: id });
  revalidatePath("/settings");
  redirect("/settings?saved=shoes");
}

/** Switch a feature flag on or off (Settings → System). */
export async function toggleFlag(formData: FormData) {
  const name = String(formData.get("name") ?? "") as FlagName;
  if (!(name in FLAGS)) throw new Error("Unknown flag");
  const on = formData.get("on") === "true";
  const db = await createClient();
  await setFlag(db, name, on);
  await emitEvent(db, { type: "flag.changed", source: "you", entity: "flag", entityId: name, payload: { on } });
  revalidatePath("/settings/system");
  revalidatePath("/");
  redirect("/settings/system?saved=flags");
}

/** Bike or swim thresholds from today. Old rows stay, so past load keeps its thresholds; then every activity is scored again. */
export async function saveSportProfile(formData: FormData) {
  const sport = String(formData.get("sport") ?? "");
  if (sport !== "bike" && sport !== "swim") throw new Error("Unknown sport");
  const css = String(formData.get("css") ?? "").trim();
  const cssS = /^\d{1,2}:\d{2}$/.test(css) ? Number(css.split(":")[0]) * 60 + Number(css.split(":")[1]) : intIn(css, 50, 300);
  const row = {
    sport,
    valid_from: todayIso(TIME_ZONE),
    lthr: intIn(formData.get("lthr"), 80, 220),
    ftp_w: sport === "bike" ? intIn(formData.get("ftp"), 50, 600) : null,
    css_s_per_100m: sport === "swim" && cssS && cssS >= 50 && cssS <= 300 ? cssS : null,
    source: formData.get("source") === "estimate" ? "estimate" : "you",
    notes: String(formData.get("notes") ?? "").trim().slice(0, 500) || null,
  };
  if (!row.lthr && !row.ftp_w && !row.css_s_per_100m) redirect("/settings/sports?error=empty");
  const db = await createClient();
  const { data: me } = await db.auth.getUser();
  if (!me.user) redirect("/login");
  const { error } = await db.from("sport_profiles").upsert(row, { onConflict: "user_id,sport,valid_from" });
  if (error) throw new Error(`Could not save: ${error.message}`);
  const r = await rescoreAll(db, me.user.id, todayIso(TIME_ZONE));
  await emitEvent(db, { type: "sport_profile.saved", source: "you", entity: "sport_profile", entityId: `${sport}:${row.valid_from}`, payload: { ...row, rescored: r.changed } });
  revalidatePath("/settings/sports");
  revalidatePath("/metrics/performance");
  redirect(`/settings/sports?saved=${sport}&changed=${r.changed}`);
}

/** Score every activity again with today's methods and thresholds, and rebuild fitness per sport. */
export async function recalculateLoad() {
  const db = await createClient();
  const { data: me } = await db.auth.getUser();
  if (!me.user) redirect("/login");
  const r = await rescoreAll(db, me.user.id, todayIso(TIME_ZONE));
  await emitEvent(db, { type: "load.recalculated", source: "you", payload: r });
  revalidatePath("/settings/sports");
  revalidatePath("/metrics/performance");
  revalidatePath("/");
  redirect(`/settings/sports?saved=load&changed=${r.changed}&acts=${r.activities}`);
}

/** Where and at what hour you usually train, for the heat-adjusted pace targets. */
export async function saveTrainingPlace(formData: FormData) {
  const lat = Number(String(formData.get("lat") ?? "").replace(",", "."));
  const lon = Number(String(formData.get("lon") ?? "").replace(",", "."));
  const hour = intIn(formData.get("hour"), 0, 23);
  const name = String(formData.get("name") ?? "").trim().slice(0, 60) || "Home";
  if (!(lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) || hour === null) redirect("/settings/system?error=place");
  const db = await createClient();
  const { error } = await db.from("settings").upsert({ key: "training_place", value: { name, lat, lon, hour }, updated_at: new Date().toISOString() }, { onConflict: "user_id,key" });
  if (error) throw new Error(error.message);
  // The stored forecast was for the old place or hour.
  await db.from("weather_daily").delete().gte("date", todayIso(TIME_ZONE));
  await emitEvent(db, { type: "training_place.saved", source: "you", payload: { name, hour } });
  revalidatePath("/settings/system");
  revalidatePath("/");
  redirect("/settings/system?saved=place");
}

/** Writes model summaries for activities that only have a template one, newest first, a batch at a time. */
export async function backfillSummaries() {
  const db = await createClient();
  const { data: me } = await db.auth.getUser();
  if (!me.user) redirect("/login");
  const ids = await missingSummaries(db, 12);
  let written = 0;
  let last = "";
  const started = Date.now();
  for (const id of ids) {
    if (Date.now() - started > 45000) break; // stay inside the function's time limit
    const r = await refreshSummary(db, id).catch((e) => ({ written: false, reason: e instanceof Error ? e.message : String(e) }));
    if (r.written) written++;
    else last = r.reason ?? "";
    if (/429|quota|rate/i.test(last)) break; // free-tier limit: try again later
  }
  await emitEvent(db, { type: "summaries.backfill", source: "you", payload: { written, tried: ids.length, summary: `${written} summaries written` } });
  revalidatePath("/settings/system");
  redirect(`/settings/system?saved=summaries&n=${written}${last ? `&why=${encodeURIComponent(last.slice(0, 120))}` : ""}`);
}

/** A new personal token for the MCP server. Only its hash is stored; the token is shown once. */
export async function createMcpToken(): Promise<string> {
  const db = await createClient();
  const { data: me } = await db.auth.getUser();
  if (!me.user) throw new Error("Signed out");
  const token = newToken();
  const { error } = await db.from("settings").upsert({ key: "mcp.token_hash", value: hashToken(token), updated_at: new Date().toISOString() }, { onConflict: "user_id,key" });
  if (error) throw new Error(error.message);
  await emitEvent(db, { type: "mcp.token", source: "you", payload: { summary: "New MCP token; the old one stops working" } });
  return token;
}
