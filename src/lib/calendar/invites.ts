// Work calendar by meeting invites: keeps one invite per planned session in
// step with the plan, and acts on Outlook's answers (accept, decline, propose
// a new time).
//
// Needs: RESEND_API_KEY (sending, over SMTP), CALENDAR_FROM (e.g.
// "Bloomie <plan@yourdomain.be>", a domain verified in Resend), and
// optionally CALENDAR_ORGANIZER (the address that receives Outlook's answers;
// defaults to the From address) and RESEND_WEBHOOK_SECRET (inbound).
import type { SupabaseClient } from "@supabase/supabase-js";
import nodemailer from "nodemailer";
import { addDays } from "../../engine/metrics/dates.ts";
import { buildInvite, type InviteMethod, type ParsedIcs } from "../../engine/calendar/ics.ts";
import { blockHash, DEFAULT_CALENDAR, fromProposal, planBlocks, type BlockPlan, type CalendarSettings, type SessionIn } from "../../engine/calendar/block.ts";
import { checkChange } from "../../engine/guard/guard.ts";
import type { SessionType, Workout } from "../../engine/plan/library.ts";
import { planZonesFull } from "../data/tri.ts";
import { guardState } from "../coach/state.ts";
import { emitEvent } from "../data/events.ts";

const KEY = "calendar";
const MAX_SENDS_PER_RUN = 30; // Resend's free plan allows 100 a day

export async function getCalendarSettings(db: SupabaseClient, userId?: string): Promise<CalendarSettings> {
  let q = db.from("settings").select("value").eq("key", KEY);
  if (userId) q = q.eq("user_id", userId);
  const { data } = await q.maybeSingle();
  const v = (data as { value: Partial<CalendarSettings> } | null)?.value ?? {};
  return {
    ...DEFAULT_CALENDAR,
    ...v,
    times: { ...DEFAULT_CALENDAR.times, ...(v.times ?? {}) },
    buffers: { ...DEFAULT_CALENDAR.buffers, ...(v.buffers ?? {}) },
  };
}

export async function saveCalendarSettings(db: SupabaseClient, s: CalendarSettings): Promise<void> {
  const { error } = await db.from("settings").upsert({ key: KEY, value: s, updated_at: new Date().toISOString() }, { onConflict: "user_id,key" });
  if (error) throw new Error(`Saving calendar settings: ${error.message}`);
}

export function mailConfig(): { ok: true; from: string; organizer: string } | { ok: false; missing: string[] } {
  const missing = ["RESEND_API_KEY", "CALENDAR_FROM"].filter((k) => !process.env[k]);
  if (missing.length) return { ok: false, missing };
  const from = process.env.CALENDAR_FROM!;
  const organizer = process.env.CALENDAR_ORGANIZER || (/<([^>]+)>/.exec(from)?.[1] ?? from);
  return { ok: true, from, organizer };
}

let transport: nodemailer.Transporter | null = null;
function smtp() {
  transport ??= nodemailer.createTransport({ host: "smtp.resend.com", port: 465, secure: true, auth: { user: "resend", pass: process.env.RESEND_API_KEY } });
  return transport;
}

export async function sendInviteMail(x: { to: string; method: InviteMethod; ics: string; subject: string; text: string }) {
  const cfg = mailConfig();
  if (!cfg.ok) throw new Error(`Missing ${cfg.missing.join(", ")}`);
  await smtp().sendMail({
    from: cfg.from,
    to: x.to,
    subject: x.subject,
    text: x.text,
    // nodemailer adds the text/calendar part with the method parameter Outlook needs, plus an .ics attachment.
    icalEvent: { method: x.method, filename: x.method === "CANCEL" ? "cancel.ics" : "invite.ics", content: x.ics },
  });
}

export async function sendNotice(to: string, subject: string, text: string) {
  const cfg = mailConfig();
  if (!cfg.ok) return;
  await smtp().sendMail({ from: cfg.from, to, subject, text });
}

type SessRow = { id: number; date: string; slot: "am" | "pm" | "single"; start_time: string | null; session_type: SessionType; title: string; planned_duration_s: number | null; status: string; structure: { workout?: Workout } | null };
type InviteRow = { id: number; session_id: number | null; uid: string; sequence: number; status: string; start_at: string; end_at: string; hash: string; parts: BlockPlan["parts"] };

const SESS_COLS = "id, date, slot, start_time, session_type, title, planned_duration_s, status, structure";
const toIn = (s: SessRow): SessionIn => ({
  id: Number(s.id),
  date: s.date,
  slot: s.slot,
  startTime: s.start_time ? s.start_time.slice(0, 5) : null,
  type: s.session_type,
  title: s.title,
  plannedSeconds: s.planned_duration_s ? Number(s.planned_duration_s) : null,
  workout: s.structure?.workout ?? null,
});

export const uidFor = (userId: string, sessionId: number) => `bloomie-${userId.slice(0, 8)}-s${sessionId}@bloomie.app`;

export type InviteSyncResult = { skipped?: string; sent: number; updated: number; cancelled: number; failed: number; errors: string[] };

/** Sends, updates and cancels invites so the work calendar matches the plan from today on. */
export async function syncInvites(db: SupabaseClient, userId: string, today: string, timeZone: string, now = new Date()): Promise<InviteSyncResult> {
  const r: InviteSyncResult = { sent: 0, updated: 0, cancelled: 0, failed: 0, errors: [] };
  const s = await getCalendarSettings(db, userId);
  if (!s.enabled || !s.workEmail) return { ...r, skipped: "Calendar invites are off" };
  const cfg = mailConfig();
  if (!cfg.ok) return { ...r, skipped: `Missing ${cfg.missing.join(", ")}` };

  const [winRes, invRes, zones] = await Promise.all([
    db.from("plan_sessions").select(SESS_COLS).eq("user_id", userId).gte("date", today).lte("date", addDays(today, s.horizonDays)).eq("status", "planned"),
    db.from("calendar_invites").select("id, session_id, uid, sequence, status, start_at, end_at, hash, parts").eq("user_id", userId).eq("status", "active").gte("end_at", now.toISOString()),
    planZonesFull(db),
  ]);
  const invites = (invRes.data ?? []) as InviteRow[];
  const sessions = (winRes.data ?? []) as SessRow[];
  // Sessions with a live invite but now outside the window (moved far ahead): look them up too.
  const known = new Set(sessions.map((x) => Number(x.id)));
  const extraIds = invites.map((i) => i.session_id).filter((x): x is number => x !== null && !known.has(Number(x)));
  if (extraIds.length) {
    const { data } = await db.from("plan_sessions").select(SESS_COLS).in("id", extraIds).eq("status", "planned");
    sessions.push(...((data ?? []) as SessRow[]));
  }
  // Blocks are planned per day together, so same-day sessions never overlap.
  const blocks = planBlocks(sessions.map(toIn), s, zones, timeZone).filter((b) => b.end > now);
  const byInvite = new Map(invites.filter((i) => i.session_id !== null).map((i) => [Number(i.session_id), i]));
  const wanted = new Set(blocks.map((b) => b.sessionId));
  let budget = MAX_SENDS_PER_RUN;
  const stamp = new Date();
  const organizer = { email: cfg.organizer, name: "Bloomie" };
  const attendee = { email: s.workEmail };

  for (const b of blocks) {
    if (budget <= 0) break;
    const inv = byInvite.get(b.sessionId);
    const hash = blockHash(b, `${s.private}|${s.location ?? ""}`);
    if (inv && inv.hash === hash) continue;
    const sequence = inv ? inv.sequence + 1 : 0;
    const uid = inv?.uid ?? uidFor(userId, b.sessionId);
    const ics = buildInvite({ method: "REQUEST", uid, sequence, start: b.start, end: b.end, summary: b.summary, description: b.description, organizer, attendee, private: s.private, location: s.location, stamp });
    try {
      budget--;
      await sendInviteMail({ to: s.workEmail, method: "REQUEST", ics, subject: inv ? `Updated: ${b.summary}` : b.summary, text: b.description });
      const row = { session_id: b.sessionId, uid, sequence, status: "active", start_at: b.start.toISOString(), end_at: b.end.toISOString(), parts: b.parts, hash, last_sent_at: stamp.toISOString(), last_error: null, updated_at: stamp.toISOString() };
      if (inv) {
        await db.from("calendar_invites").update(row).eq("id", inv.id);
        r.updated++;
      } else {
        await db.from("calendar_invites").insert({ ...row, user_id: userId });
        r.sent++;
      }
    } catch (e) {
      r.failed++;
      const msg = e instanceof Error ? e.message : String(e);
      r.errors.push(msg);
      if (inv) await db.from("calendar_invites").update({ last_error: msg.slice(0, 300) }).eq("id", inv.id);
    }
  }

  for (const inv of invites) {
    if (budget <= 0) break;
    if (inv.session_id !== null && wanted.has(Number(inv.session_id))) continue;
    if (new Date(inv.start_at) <= now) continue; // already started: leave it as history
    const sequence = inv.sequence + 1;
    const ics = buildInvite({ method: "CANCEL", uid: inv.uid, sequence, start: new Date(inv.start_at), end: new Date(inv.end_at), summary: s.title, description: "Removed from the plan.", organizer, attendee, private: s.private, stamp });
    try {
      budget--;
      await sendInviteMail({ to: s.workEmail, method: "CANCEL", ics, subject: `Cancelled: ${s.title}`, text: "This session was removed from your Bloomie plan." });
      await db.from("calendar_invites").update({ status: "cancelled", sequence, last_sent_at: stamp.toISOString(), last_error: null, updated_at: stamp.toISOString() }).eq("id", inv.id);
      r.cancelled++;
    } catch (e) {
      r.failed++;
      r.errors.push(e instanceof Error ? e.message : String(e));
    }
  }
  if (r.sent || r.updated || r.cancelled || r.failed) {
    await emitEvent(db, { type: "calendar.synced", source: "sync", entity: "calendar", entityId: null, payload: { sent: r.sent, updated: r.updated, cancelled: r.cancelled, failed: r.failed, errors: r.errors.slice(0, 3) } }, userId).catch(() => {});
  }
  return r;
}

export type AnswerOutcome = { outcome: string; detail: Record<string, unknown> };

/** Acts on an answer from Outlook: REPLY (accepted, tentative, declined) or COUNTER (propose new time). */
export async function handleAnswer(db: SupabaseClient, userId: string, msg: ParsedIcs, fromAddr: string, today: string, timeZone: string): Promise<AnswerOutcome> {
  const s = await getCalendarSettings(db, userId);
  const from = fromAddr.trim().toLowerCase();
  if (!s.workEmail || from !== s.workEmail.toLowerCase()) return { outcome: "ignored: not from your work address", detail: { from } };
  if (!msg.uid) return { outcome: "ignored: no event id", detail: {} };
  const { data } = await db.from("calendar_invites").select("id, session_id, uid, sequence, status, start_at, end_at, hash, parts").eq("user_id", userId).eq("uid", msg.uid).maybeSingle();
  const inv = data as InviteRow | null;
  if (!inv || inv.session_id === null) return { outcome: "ignored: unknown event", detail: { uid: msg.uid } };

  if (msg.method === "REPLY") {
    await db.from("calendar_invites").update({ partstat: msg.partstat, updated_at: new Date().toISOString() }).eq("id", inv.id);
    if (msg.partstat === "DECLINED") {
      await emitEvent(db, { type: "calendar.declined", source: "you", entity: "plan_session", entityId: inv.session_id, payload: { comment: msg.comment } }, userId);
      return { outcome: "declined: shown on Today to reschedule", detail: { session: inv.session_id } };
    }
    return { outcome: `reply: ${(msg.partstat ?? "unknown").toLowerCase()}`, detail: {} };
  }

  if (msg.method === "COUNTER") {
    if (!msg.start || !msg.end || msg.end <= msg.start) return { outcome: "ignored: proposal without a time", detail: {} };
    const p = fromProposal({ parts: inv.parts }, msg.start, msg.end, timeZone);
    const refuse = async (why: string[]) => {
      // Re-send the current invite so Outlook drops the proposal and keeps the planned time.
      await db.from("calendar_invites").update({ hash: "resend" }).eq("id", inv.id);
      await syncInvites(db, userId, today, timeZone);
      await sendNotice(s.workEmail!, "Bloomie kept the planned time", `Your proposed time wasn't used:\n\n- ${why.join("\n- ")}\n\nOpen Bloomie to move the session another way.`).catch(() => {});
      await emitEvent(db, { type: "calendar.counter_refused", source: "you", entity: "plan_session", entityId: inv.session_id, payload: { proposed: p, problems: why } }, userId);
      return { outcome: "proposal refused", detail: { proposed: p, problems: why } };
    };
    if (p.date < today) return refuse(["The proposed day is in the past."]);
    if (p.workoutMinutes < 15) return refuse(["The proposed slot leaves less than 15 minutes to train once getting ready and showering are counted."]);
    const { data: sess } = await db.from("plan_sessions").select("id, date, planned_duration_s").eq("id", inv.session_id).maybeSingle();
    const cur = sess as { id: number; date: string; planned_duration_s: number | null } | null;
    if (!cur) return { outcome: "ignored: session no longer exists", detail: {} };
    if (p.date !== cur.date) {
      const check = checkChange({ kind: "move", session_id: Number(cur.id), new_date: p.date, reason: "Proposed new time in Outlook" }, await guardState(db, today));
      if (!check.ok) return refuse(check.problems);
    }
    const patch: Record<string, unknown> = { date: p.date, start_time: p.startTime };
    if (p.shortened) patch.planned_duration_s = p.workoutMinutes * 60;
    const { applyPlanChange } = await import("../data/plan-changes.ts");
    await applyPlanChange(db, [{ op: "update", table: "plan_sessions", id: Number(cur.id), patch }], {
      source: "you",
      userId,
      reason: `Moved in Outlook to ${p.date} ${p.startTime}${p.shortened ? `, shortened to ${p.workoutMinutes} min to fit` : ""}`,
      skipCalendar: true,
    });
    // The updated invite at the new time is Outlook's confirmation.
    const sync = await syncInvites(db, userId, today, timeZone);
    return { outcome: p.shortened ? "moved and shortened" : "moved", detail: { ...p, sync } };
  }
  return { outcome: `ignored: method ${msg.method ?? "none"}`, detail: {} };
}
