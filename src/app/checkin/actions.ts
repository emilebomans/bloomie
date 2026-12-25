"use server";
// The morning check-in and "Not feeling 100%". Both write the daily log, then
// change the plan through applyPlanChange, so every change shows its reason
// and can be undone.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server.ts";
import { addDays, todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { emitEvent } from "@/lib/data/events.ts";
import { applyPlanChange } from "@/lib/data/plan-changes.ts";
import { applyMorningRules, editsToOps, loadSessions, planZones, toPlanDays } from "@/lib/data/plan.ts";
import { latestZones } from "@/lib/data/zones.ts";
import { BODY_PARTS, NOT_FEELING_LABEL, notFeeling, partLabel, soreSpot, type BodyPart, type BodySpot, type NotFeeling } from "@/engine/plan/adapt.ts";

const scale = (v: FormDataEntryValue | null) => {
  const n = Number(v);
  return v !== null && v !== "" && Number.isInteger(n) && n >= 1 && n <= 5 ? n : null;
};

function spotsFrom(f: FormData): BodySpot[] {
  const out: BodySpot[] = [];
  for (const b of BODY_PARTS) {
    const sev = scale(f.get(`sev_${b.key}`));
    if (!sev) continue;
    const side = String(f.get(`side_${b.key}`) ?? "both");
    const trend = String(f.get(`trend_${b.key}`) ?? "same");
    out.push({ part: b.key, side: side === "left" || side === "right" ? side : "both", severity: sev, trend: trend === "better" || trend === "worse" ? trend : "same" });
  }
  return out;
}

export async function saveCheckin(f: FormData) {
  const db = await createClient();
  const today = todayIso(TIME_ZONE);
  const spots = spotsFrom(f);
  const row = {
    date: today,
    sleep_quality: scale(f.get("sleep_quality")),
    fatigue: scale(f.get("fatigue")),
    soreness: scale(f.get("soreness")),
    stress: scale(f.get("stress")),
    mood: scale(f.get("mood")),
    body_map: spots,
    checked_in_at: new Date().toISOString(),
  };
  const { error } = await db.from("daily_log").upsert(row, { onConflict: "user_id,date" });
  if (error) throw new Error(`Could not save the check-in: ${error.message}`);
  await emitEvent(db, { type: "checkin.saved", source: "you", entity: "daily_log", entityId: today, payload: { ...row, body_map: spots } });

  // A sore spot changes the next days; the morning rules then look at today again.
  let changed = 0;
  const rows = await loadSessions(db, today, addDays(today, 2));
  const z = planZones(await latestZones(db));
  const edits = soreSpot(spots, today, toPlanDays(rows), z);
  if (edits.length) {
    const worst = spots.filter((s) => s.severity >= 3).sort((a, b) => b.severity - a.severity)[0];
    const r = await applyPlanChange(db, editsToOps(edits, rows, z, today), { source: "you", summary: `Check-in: sore ${partLabel(worst)} (${worst.severity}/5), ${edits.length} session${edits.length === 1 ? "" : "s"} eased`, reason: edits[0].reason });
    changed += r.versionId ? edits.length : 0;
  }
  try {
    const m = await applyMorningRules(db, today, undefined, { force: true });
    changed += m.changed;
  } catch {
    // The check-in is saved; the rules run again on the next visit.
  }
  revalidatePath("/");
  revalidatePath("/calendar");
  redirect(`/?checkin=1${changed ? `&changed=${changed}` : ""}`);
}

export async function notFeeling100(f: FormData) {
  const kind = String(f.get("kind") ?? "") as NotFeeling;
  if (!(kind in NOT_FEELING_LABEL)) throw new Error("Pick how you feel");
  const days = Math.min(14, Math.max(1, Number(f.get("days")) || 1));
  const partRaw = String(f.get("part") ?? "");
  const part = BODY_PARTS.some((b) => b.key === partRaw) ? (partRaw as BodyPart) : null;
  const side = String(f.get("side") ?? "both");
  const db = await createClient();
  const today = todayIso(TIME_ZONE);

  // Log it, so the morning rules, the coach's checks and the risk model know.
  const { data: existing } = await db.from("daily_log").select("body_map").eq("date", today).maybeSingle();
  const map = ((existing as { body_map: BodySpot[] } | null)?.body_map ?? []).filter((s) => s.part !== part);
  if (kind === "sore" && part) map.push({ part, side: side === "left" || side === "right" ? side : "both", severity: 3, trend: "same" });
  const lower = part ? !!BODY_PARTS.find((b) => b.key === part)?.lower : true;
  await db.from("daily_log").upsert(
    { date: today, ...(kind === "ill" ? { illness: true } : {}), ...(kind === "sore" && lower ? { pain: true } : {}), ...(kind === "sore" ? { body_map: map } : {}) },
    { onConflict: "user_id,date" },
  );

  const rows = await loadSessions(db, today, addDays(today, days + 3));
  const z = planZones(await latestZones(db));
  const edits = notFeeling(kind, days, today, toPlanDays(rows), z, part);
  const where = kind === "sore" && part ? ` (${partLabel({ part, side: side === "left" || side === "right" ? side : "both" })})` : "";
  const r = edits.length
    ? await applyPlanChange(db, editsToOps(edits, rows, z, today), { source: "you", summary: `Not feeling 100%: ${NOT_FEELING_LABEL[kind].toLowerCase()}${where} for ${days} day${days === 1 ? "" : "s"}, ${edits.length} session${edits.length === 1 ? "" : "s"} changed`, reason: edits[0].reason })
    : null;
  await emitEvent(db, { type: "not_feeling", source: "you", payload: { kind, days, part, side, changed: edits.length, version: r?.versionId ?? null } });
  revalidatePath("/");
  revalidatePath("/calendar");
  redirect(`/?adapted=${edits.length}&kind=${kind}`);
}
