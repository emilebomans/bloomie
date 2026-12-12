"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server.ts";
import { emitEvent } from "@/lib/data/events.ts";
import { FLAGS, setFlag, type FlagName } from "@/lib/data/settings.ts";
import { todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";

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
