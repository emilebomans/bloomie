// POST /api/calendar/inbound: Resend's `email.received` webhook. Outlook's
// answers to Bloomie's invites (accept, decline, propose a new time) arrive
// here. Signed by Resend (Svix headers); only mail from your work address,
// about an invite Bloomie sent, is acted on.
import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin.ts";
import { handleAnswer } from "@/lib/calendar/invites.ts";
import { verifySvix } from "@/lib/calendar/svix.ts";
import { parseIcs } from "@/engine/calendar/ics.ts";
import { todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function resend(path: string) {
  const res = await fetch(`https://api.resend.com${path}`, { headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}` } });
  if (!res.ok) throw new Error(`Resend ${path}: ${res.status}`);
  return res.json();
}

/** The calendar part of a received email: an .ics / text/calendar attachment, or inline in the text. */
async function calendarText(emailId: string): Promise<{ ics: string | null; from: string }> {
  const email = await resend(`/emails/receiving/${emailId}`);
  const from = String(email.from ?? "").replace(/^.*<([^>]+)>.*$/, "$1");
  const inline = [email.text, email.html].find((t: unknown) => typeof t === "string" && t.includes("BEGIN:VCALENDAR")) as string | undefined;
  try {
    const list = await resend(`/emails/receiving/${emailId}/attachments`);
    const items = (list.data ?? list.attachments ?? []) as { filename?: string; content_type?: string; download_url?: string }[];
    const cal = items.find((a) => /calendar/i.test(a.content_type ?? "") || /\.ics$/i.test(a.filename ?? ""));
    if (cal?.download_url) {
      const r = await fetch(cal.download_url);
      if (r.ok) return { ics: await r.text(), from };
    }
  } catch {
    // fall back to the inline copy
  }
  if (inline) return { ics: inline.slice(inline.indexOf("BEGIN:VCALENDAR")), from };
  return { ics: null, from };
}

export async function POST(request: NextRequest) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  const userId = process.env.BLOOMIE_USER_ID;
  if (!secret || !userId || !process.env.RESEND_API_KEY) return NextResponse.json({ error: "not configured" }, { status: 503 });
  const body = await request.text();
  const ok = verifySvix(body, { id: request.headers.get("svix-id"), ts: request.headers.get("svix-timestamp"), sig: request.headers.get("svix-signature") }, secret);
  if (!ok) return NextResponse.json({ error: "bad signature" }, { status: 401 });
  const event = JSON.parse(body) as { type?: string; data?: { email_id?: string; id?: string } };
  if (event.type !== "email.received") return NextResponse.json({ ignored: event.type ?? "no type" });
  const emailId = event.data?.email_id ?? event.data?.id;
  if (!emailId) return NextResponse.json({ ignored: "no email id" });

  const db = createAdminClient();
  // The same email twice (webhook retries) is handled once.
  const { data: seen } = await db.from("calendar_messages").select("id").eq("provider_id", emailId).maybeSingle();
  if (seen) return NextResponse.json({ duplicate: true });

  const { ics, from } = await calendarText(emailId);
  if (!ics) {
    await db.from("calendar_messages").insert({ user_id: userId, provider_id: emailId, from_addr: from, outcome: "ignored: no calendar part" });
    return NextResponse.json({ ignored: "no calendar part" });
  }
  const msg = parseIcs(ics, TIME_ZONE);
  const res = await handleAnswer(db, userId, msg, from, todayIso(TIME_ZONE), TIME_ZONE).catch((e) => ({ outcome: `failed: ${e instanceof Error ? e.message : String(e)}`, detail: {} }));
  await db.from("calendar_messages").insert({
    user_id: userId,
    provider_id: emailId,
    from_addr: from,
    method: msg.method,
    uid: msg.uid,
    partstat: msg.partstat,
    proposed_start: msg.method === "COUNTER" ? msg.start?.toISOString() ?? null : null,
    proposed_end: msg.method === "COUNTER" ? msg.end?.toISOString() ?? null : null,
    outcome: res.outcome,
    detail: res.detail,
  });
  return NextResponse.json({ outcome: res.outcome });
}
