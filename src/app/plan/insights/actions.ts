"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server.ts";
import { emitEvent } from "@/lib/data/events.ts";
import { addDays, todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { EXPERIMENT_METRICS, EXPERIMENT_TEMPLATES } from "@/engine/insights/engine.ts";

const RESPONSES = ["will_do", "not_now", "not_relevant", "did_it"];
const KEY = /^[a-z]+\.[a-z_]+$/;
const ISO = /^\d{4}-\d{2}-\d{2}$/;

export async function respond(formData: FormData) {
  const key = String(formData.get("key") ?? "");
  const response = String(formData.get("response") ?? "");
  if (!KEY.test(key) || !RESPONSES.includes(response)) throw new Error("Unknown response");
  const severity = Number(formData.get("severity"));
  const metric = formData.get("metric_value");
  const metricValue = metric !== null && metric !== "" && Number.isFinite(Number(metric)) ? Number(metric) : null;
  const constraints = formData
    .getAll("constraints")
    .map(String)
    .filter((c) => /^[a-z_]{1,40}$/.test(c))
    .slice(0, 5);
  const db = await createClient();
  const { error } = await db.from("insight_responses").insert({
    insight_key: key,
    response,
    constraints,
    note: String(formData.get("note") ?? "").trim().slice(0, 2000) || null,
    severity: severity >= 1 && severity <= 3 ? severity : null,
    metric_value: metricValue,
    responded_on: todayIso(TIME_ZONE),
  });
  if (error) throw new Error(`Could not save: ${error.message}`);
  await emitEvent(db, { type: "insight.answered", source: "you", entity: "insight", entityId: key, payload: { response, constraints, severity: severity >= 1 && severity <= 3 ? severity : null, metric_value: metricValue } });
  revalidatePath("/plan/insights");
  revalidatePath("/");
  redirect(`/plan/insights?saved=${encodeURIComponent(key)}#${key.replace(".", "-")}`);
}

export async function startExperiment(formData: FormData) {
  const template = String(formData.get("template") ?? "");
  const t = EXPERIMENT_TEMPLATES.find((x) => x.key === template);
  const today = todayIso(TIME_ZONE);
  const start = String(formData.get("start_date") ?? today);
  if (!ISO.test(start)) throw new Error("Bad start date");
  const days = Math.min(28, Math.max(7, Number(formData.get("days") ?? 14) || 14));
  let title = t?.title ?? String(formData.get("title") ?? "").trim().slice(0, 120);
  const intervention = t?.intervention ?? (String(formData.get("intervention") ?? "").trim().slice(0, 500) || null);
  const metrics: string[] = t?.metrics ?? formData.getAll("metrics").map(String).filter((m) => m in EXPERIMENT_METRICS);
  if (!t) {
    if (!title) redirect("/plan/insights?view=experiments&error=title");
    if (!metrics.length) redirect("/plan/insights?view=experiments&error=metrics");
  }
  if (days !== 14 && t) title = `${title.replace(/for 14 days/, `for ${days} days`)}`;
  const db = await createClient();
  const { error } = await db.from("experiments").insert({
    template: t ? t.key : "custom",
    title,
    intervention,
    start_date: start,
    end_date: addDays(start, days - 1),
    metrics,
    status: "running",
  });
  if (error) throw new Error(`Could not save: ${error.message}`);
  await emitEvent(db, { type: "experiment.started", source: "you", entity: "experiment", payload: { template: t ? t.key : "custom", title, start_date: start, days, metrics } });
  revalidatePath("/plan/insights");
  redirect("/plan/insights?view=experiments");
}

export async function endExperiment(formData: FormData) {
  const id = Number(formData.get("id"));
  const status = String(formData.get("status") ?? "");
  if (!Number.isInteger(id) || !["done", "stopped"].includes(status)) throw new Error("Bad request");
  const db = await createClient();
  const { error } = await db
    .from("experiments")
    .update({ status, notes: String(formData.get("notes") ?? "").trim().slice(0, 2000) || null })
    .eq("id", id);
  if (error) throw new Error(`Could not save: ${error.message}`);
  await emitEvent(db, { type: "experiment.ended", source: "you", entity: "experiment", entityId: id, payload: { status } });
  revalidatePath("/plan/insights");
  redirect("/plan/insights?view=experiments");
}
