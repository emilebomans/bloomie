"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server.ts";
import { todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { confirmFact, setFact, type Fact } from "@/lib/data/memory.ts";
import { emitEvent } from "@/lib/data/events.ts";
import type { FactKind } from "@/engine/coach/memory.ts";

const back = (f: FormData) => (String(f.get("back") ?? "") === "/" ? "/" : "/settings/memory");
const done = (to: string) => {
  revalidatePath("/settings/memory");
  revalidatePath("/");
  revalidatePath("/calendar");
  redirect(to);
};

/** Confirm a suggested fact. An "avoid" fact moves the next 4 weeks' sessions off that time. */
export async function confirmFactAction(f: FormData) {
  const id = Number(f.get("id"));
  const db = await createClient();
  const { data } = await db.from("memory_facts").select("key, kind, text, data").eq("id", id).maybeSingle();
  const fact = data as Pick<Fact, "key" | "kind" | "text" | "data"> | null;
  if (fact) {
    const r = await confirmFact(db, fact, "behaviour", todayIso(TIME_ZONE));
    await emitEvent(db, { type: "memory.confirmed", source: "you", payload: { key: fact.key, moved: r.moved, summary: fact.text } });
  }
  done(back(f));
}

export async function dismissFactAction(f: FormData) {
  const db = await createClient();
  const fact = await setFact(db, Number(f.get("id")), { dismissed: true, confirmed: false });
  if (fact) await emitEvent(db, { type: "memory.deleted", source: "you", payload: { key: fact.key, summary: fact.text } });
  done(back(f));
}

export async function restoreFactAction(f: FormData) {
  const db = await createClient();
  await setFact(db, Number(f.get("id")), { dismissed: false });
  done("/settings/memory");
}

export async function editFactAction(f: FormData) {
  const text = String(f.get("text") ?? "").trim().slice(0, 300);
  if (!text) done("/settings/memory");
  const db = await createClient();
  await setFact(db, Number(f.get("id")), { text });
  done("/settings/memory");
}

/** Tell Bloomie something yourself. */
export async function addFactAction(f: FormData) {
  const text = String(f.get("text") ?? "").trim().slice(0, 300);
  const kind = (["preference", "constraint", "goal", "other"].includes(String(f.get("kind"))) ? String(f.get("kind")) : "other") as FactKind;
  if (!text) done("/settings/memory");
  const db = await createClient();
  await confirmFact(db, { kind, text, data: null, key: `you:${text.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 60)}` }, "you", todayIso(TIME_ZONE));
  done("/settings/memory");
}

export async function dismissNoteAction(f: FormData) {
  const db = await createClient();
  await db.from("coach_notes").update({ dismissed: true }).eq("id", Number(f.get("id")));
  revalidatePath("/");
  redirect("/");
}
