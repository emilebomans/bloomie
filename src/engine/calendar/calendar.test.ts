import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { buildInvite, foldLine, icsText, parseIcs, parseIcsDate } from "./ics.ts";
import { blockHash, DEFAULT_CALENDAR, describe, fromProposal, planBlocks, validateSettings, workoutParts, type SessionIn } from "./block.ts";
import { workoutByKey, totals, type PlanZones } from "../plan/library.ts";
import { customWorkout } from "../plan/custom.ts";
import { verifySvix } from "../../lib/calendar/svix.ts";

const Z: PlanZones = { lt1: 160, lthr: 182, thresholdPace: 290 };
const TZ = "Europe/Brussels";
const S = { ...DEFAULT_CALENDAR, enabled: true, workEmail: "emile@work.com" };

const base = { organizer: { email: "plan@bloomie.example", name: "Bloomie" }, attendee: { email: "emile@work.com" }, private: true, stamp: new Date("2026-12-14T00:00:00Z") };

test("an invite is a valid iTIP REQUEST that Outlook shows as busy and lets you counter", () => {
  const ics = buildInvite({ ...base, method: "REQUEST", uid: "bloomie-1-s5@bloomie.app", sequence: 2, start: new Date("2026-12-15T06:00:00Z"), end: new Date("2026-12-15T07:20:00Z"), summary: "Training · Easy run, 45 min", description: "Line one\nLine two; with, punctuation" });
  assert.ok(ics.endsWith("\r\n"));
  assert.ok(!/[^\r]\n/.test(ics), "CRLF line endings only");
  for (const l of ics.split("\r\n")) assert.ok(new TextEncoder().encode(l).length <= 75, `line too long: ${l}`);
  for (const must of ["METHOD:REQUEST", "SEQUENCE:2", "DTSTART:20261215T060000Z", "DTEND:20261215T072000Z", "CLASS:PRIVATE", "X-MICROSOFT-DISALLOW-COUNTER:FALSE", "ORGANIZER;CN=\"Bloomie\":mailto:plan@bloomie.example"]) assert.ok(ics.includes(must), must);
  assert.ok(ics.includes("Training · Easy run\\, 45 min"));
  const back = parseIcs(ics);
  assert.equal(back.method, "REQUEST");
  assert.equal(back.uid, "bloomie-1-s5@bloomie.app");
  assert.equal(back.sequence, 2);
  assert.equal(back.start?.toISOString(), "2026-12-15T06:00:00.000Z");
});

test("a cancellation carries the same UID, CANCELLED and no alarm", () => {
  const ics = buildInvite({ ...base, method: "CANCEL", uid: "u1", sequence: 3, start: new Date("2026-12-15T06:00:00Z"), end: new Date("2026-12-15T07:00:00Z"), summary: "Training", description: "Removed" });
  assert.ok(ics.includes("METHOD:CANCEL") && ics.includes("STATUS:CANCELLED") && ics.includes("SEQUENCE:3"));
  assert.ok(!ics.includes("VALARM"));
});

test("text is escaped and long lines fold without splitting characters", () => {
  assert.equal(icsText("a,b;c\\d\ne"), "a\\,b\\;c\\\\d\\ne");
  const long = "DESCRIPTION:" + "é".repeat(60);
  const folded = foldLine(long);
  assert.equal(folded.replace(/\r\n /g, ""), long);
  for (const l of folded.split("\r\n")) assert.ok(new TextEncoder().encode(l).length <= 75);
});

test("Outlook's counter-proposal is read with its Windows time zone", () => {
  const counter = [
    "BEGIN:VCALENDAR",
    "METHOD:COUNTER",
    "PRODID:Microsoft Exchange Server 2010",
    "BEGIN:VTIMEZONE",
    "TZID:Romance Standard Time",
    "END:VTIMEZONE",
    "BEGIN:VEVENT",
    "ATTENDEE;PARTSTAT=TENTATIVE;CN=Emile:mailto:Emile@Work.com",
    "COMMENT:Can't do the morning\\, late meeting",
    "UID:bloomie-1-s5@bloomie.app",
    "SEQUENCE:2",
    "DTSTART;TZID=Romance Standard Time:20261215T123000",
    "DTEND;TZID=Romance Standard Time:20261215T134",
    " 500",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  const p = parseIcs(counter);
  assert.equal(p.method, "COUNTER");
  assert.equal(p.partstat, "TENTATIVE");
  assert.equal(p.attendee, "emile@work.com");
  assert.equal(p.start?.toISOString(), "2026-12-15T11:30:00.000Z", "12:30 Brussels in winter");
  assert.equal(p.end?.toISOString(), "2026-12-15T12:45:00.000Z", "folded line unfolded");
  assert.equal(p.comment, "Can't do the morning, late meeting");
  assert.equal(parseIcsDate("2026-07-01", "Europe/Brussels", TZ), null, "malformed");
  assert.equal(parseIcsDate("20260701T073000", "Europe/Brussels", TZ)?.toISOString(), "2026-07-01T05:30:00.000Z", "summer time");
});

const sess = (o: Partial<SessionIn> & { id: number }): SessionIn => ({ date: "2026-12-15", slot: "single", startTime: null, type: "easy", title: "Easy run", plannedSeconds: null, workout: null, ...o });

test("a library session's block = before + its warm-up, main and cool-down + after", () => {
  const w = workoutByKey("thr_5x6")!;
  const total = totals(w, Z).seconds;
  const [b] = planBlocks([sess({ id: 1, type: w.type, title: w.name, workout: w, plannedSeconds: total, slot: "am" })], S, Z, TZ);
  assert.equal(b.localStart, "07:00");
  assert.ok(b.parts.warmup > 0 && b.parts.cooldown > 0, "library threshold session has warm-up and cool-down");
  const expected = Math.round((S.buffers.run.before + b.parts.warmup + b.parts.main + b.parts.cooldown + S.buffers.run.after) / 5) * 5;
  assert.equal((b.end.getTime() - b.start.getTime()) / 60000, expected);
  assert.equal(b.start.toISOString(), "2026-12-15T06:00:00.000Z");
  assert.match(b.description, /warm-up/);
});

test("a hand-made easy run gets no extra warm-up; a hand-made threshold session does", () => {
  const easy = customWorkout({ sport: "running", type: "easy", minutes: 45 });
  assert.deepEqual(workoutParts(easy, 2700, "run", "easy"), { warmup: 0, main: 45, cooldown: 0 });
  const thr = customWorkout({ sport: "running", type: "threshold", minutes: 30 });
  assert.deepEqual(workoutParts(thr, 1800, "run", "threshold"), { warmup: 15, main: 30, cooldown: 10 });
  const [b] = planBlocks([sess({ id: 2, workout: easy, plannedSeconds: 2700 })], S, Z, TZ);
  assert.equal((b.end.getTime() - b.start.getTime()) / 60000, 75, "10 + 45 + 20");
});

test("gym and pool sessions use their own buffers; rest days get nothing", () => {
  const gym = customWorkout({ sport: "strength", type: "strength", minutes: 50 });
  const pool = customWorkout({ sport: "swimming", type: "easy", minutes: 40 });
  const bl = planBlocks([sess({ id: 3, type: "strength", workout: gym, plannedSeconds: 3000, slot: "pm" }), sess({ id: 4, date: "2026-12-16", workout: pool, plannedSeconds: 2400 }), sess({ id: 5, date: "2026-12-17", type: "rest", plannedSeconds: 0 })], S, Z, TZ);
  assert.equal(bl.length, 2);
  assert.equal((bl[0].end.getTime() - bl[0].start.getTime()) / 60000, 95, "20 + 50 + 25");
  assert.equal(bl[0].family, "strength");
  assert.equal((bl[1].end.getTime() - bl[1].start.getTime()) / 60000, 90, "25 + 40 + 25");
});

test("two sessions on one day never overlap", () => {
  const easy = customWorkout({ sport: "running", type: "easy", minutes: 40 });
  const bl = planBlocks([sess({ id: 6, workout: easy, plannedSeconds: 2400, startTime: "07:00" }), sess({ id: 7, workout: easy, plannedSeconds: 2400, startTime: "07:30" })], S, Z, TZ);
  assert.equal(bl[0].end.getTime(), bl[1].start.getTime());
  assert.equal(bl[1].localStart, "08:10");
});

test("the summary hides the session name when asked, and the hash changes with the time", () => {
  const easy = customWorkout({ sport: "running", type: "easy", minutes: 40, title: "Club run" });
  const [a] = planBlocks([sess({ id: 8, workout: easy, plannedSeconds: 2400 })], { ...S, showSessionName: false }, Z, TZ);
  assert.equal(a.summary, "Training");
  const [b] = planBlocks([sess({ id: 8, workout: easy, plannedSeconds: 2400, startTime: "19:00" })], { ...S, showSessionName: false }, Z, TZ);
  assert.notEqual(blockHash(a), blockHash(b));
  assert.equal(blockHash(a), blockHash({ ...a }));
  assert.ok(!/HRV|heart|pain|sick/i.test(describe("Easy run", a.parts)), "no health data in the invite");
});

test("a proposed time keeps the buffers and shortens the workout only if the slot is too short", () => {
  const parts = { before: 10, warmup: 15, main: 30, cooldown: 10, after: 20 };
  const roomy = fromProposal({ parts }, new Date("2026-12-16T11:30:00Z"), new Date("2026-12-16T13:00:00Z"), TZ);
  assert.deepEqual(roomy, { date: "2026-12-16", startTime: "12:30", workoutMinutes: 55, shortened: false });
  const tight = fromProposal({ parts }, new Date("2026-12-16T11:30:00Z"), new Date("2026-12-16T12:30:00Z"), TZ);
  assert.equal(tight.workoutMinutes, 30);
  assert.equal(tight.shortened, true);
});

test("settings are validated", () => {
  assert.deepEqual(validateSettings(S), []);
  assert.ok(validateSettings({ workEmail: "nope" }).length);
  assert.ok(validateSettings({ times: { am: "7am", pm: "18:00", single: "18:00" } }).length);
  assert.ok(validateSettings({ buffers: { ...S.buffers, run: { before: -5, after: 10 } } }).length);
});

test("Resend webhook signatures are checked the Svix way", () => {
  const secret = "whsec_" + Buffer.from("0123456789abcdef0123456789abcdef").toString("base64");
  const body = '{"type":"email.received","data":{"email_id":"abc"}}';
  const now = 1765670400;
  const sig = createHmac("sha256", Buffer.from("0123456789abcdef0123456789abcdef")).update(`msg_1.${now}.${body}`).digest("base64");
  assert.equal(verifySvix(body, { id: "msg_1", ts: String(now), sig: `v1,${sig}` }, secret, now), true);
  assert.equal(verifySvix(body + " ", { id: "msg_1", ts: String(now), sig: `v1,${sig}` }, secret, now), false, "tampered body");
  assert.equal(verifySvix(body, { id: "msg_1", ts: String(now - 600), sig: `v1,${sig}` }, secret, now), false, "too old");
  assert.equal(verifySvix(body, { id: null, ts: String(now), sig: `v1,${sig}` }, secret, now), false);
});
