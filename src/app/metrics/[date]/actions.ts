"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server.ts";
import { emitEvent } from "@/lib/data/events.ts";

const scale = (v: FormDataEntryValue | null, lo: number, hi: number) => {
  const n = Number(v);
  return v !== null && v !== "" && Number.isInteger(n) && n >= lo && n <= hi ? n : null;
};

export async function saveDailyLog(formData: FormData) {
  const date = String(formData.get("date") ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Missing date");
  const weight = Number(String(formData.get("weight_kg") ?? "").replace(",", "."));
  const db = await createClient();
  const { error } = await db.from("daily_log").upsert(
    {
      date,
      sleep_quality: scale(formData.get("sleep_quality"), 1, 5),
      fatigue: scale(formData.get("fatigue"), 1, 5),
      soreness: scale(formData.get("soreness"), 1, 5),
      stress: scale(formData.get("stress"), 1, 5),
      mood: scale(formData.get("mood"), 1, 5),
      work_load: scale(formData.get("work_load"), 1, 5),
      weight_kg: weight >= 30 && weight <= 200 ? weight : null,
      illness: formData.get("illness") === "on",
      pain: formData.get("pain") === "on",
      notes: String(formData.get("notes") ?? "").trim().slice(0, 8000) || null,
    },
    { onConflict: "user_id,date" },
  );
  if (error) throw new Error(`Could not save: ${error.message}`);
  await emitEvent(db, { type: "wellness.logged", source: "you", entity: "daily_log", entityId: date, payload: { illness: formData.get("illness") === "on", pain: formData.get("pain") === "on", fatigue: scale(formData.get("fatigue"), 1, 5), soreness: scale(formData.get("soreness"), 1, 5) } });
  revalidatePath(`/metrics/${date}`);
  redirect(`/metrics/${date}?saved=1`);
}
