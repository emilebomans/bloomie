// iCalendar (RFC 5545) invites for the work calendar, and parsing of the
// answers Outlook sends back (RFC 5546 iTIP).
//
// Bloomie is the organizer; your work address is the one attendee. Each
// planned session keeps one UID; every change re-sends METHOD:REQUEST with a
// higher SEQUENCE (Outlook keeps the highest), and a removed session sends
// METHOD:CANCEL. Outlook doesn't let an attendee drag an outside organizer's
// meeting, but "Propose new time" sends a COUNTER, which Bloomie accepts by
// moving the session and re-sending the REQUEST at the new time.

export type InviteMethod = "REQUEST" | "CANCEL";

export type Invite = {
  method: InviteMethod;
  uid: string;
  sequence: number;
  start: Date;
  end: Date;
  summary: string;
  description: string;
  organizer: { email: string; name?: string };
  attendee: { email: string; name?: string };
  /** Marked private, shown as busy. */
  private: boolean;
  location?: string | null;
  stamp: Date;
};

/** 20261214T063000Z */
export function icsUtc(d: Date): string {
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

/** Escape TEXT values (RFC 5545 3.3.11). */
export function icsText(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** Fold lines longer than 75 octets (RFC 5545 3.1), never splitting a UTF-8 character. */
export function foldLine(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out: string[] = [];
  let cur = "";
  let curBytes = 0;
  let limit = 75;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (curBytes + b > limit) {
      out.push(cur);
      cur = "";
      curBytes = 0;
      limit = 74; // continuation lines start with a space
    }
    cur += ch;
    curBytes += b;
  }
  out.push(cur);
  return out.join("\r\n ");
}

const cn = (p: { email: string; name?: string }) => (p.name ? `;CN="${p.name.replace(/"/g, "'")}"` : "");

export function buildInvite(x: Invite): string {
  const cancel = x.method === "CANCEL";
  const lines = [
    "BEGIN:VCALENDAR",
    "PRODID:-//Bloomie//Training plan//EN",
    "VERSION:2.0",
    "CALSCALE:GREGORIAN",
    `METHOD:${x.method}`,
    "BEGIN:VEVENT",
    `UID:${x.uid}`,
    `SEQUENCE:${x.sequence}`,
    `DTSTAMP:${icsUtc(x.stamp)}`,
    `DTSTART:${icsUtc(x.start)}`,
    `DTEND:${icsUtc(x.end)}`,
    `SUMMARY:${icsText(x.summary)}`,
    `DESCRIPTION:${icsText(x.description)}`,
    ...(x.location ? [`LOCATION:${icsText(x.location)}`] : []),
    `ORGANIZER${cn(x.organizer)}:mailto:${x.organizer.email}`,
    `ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE${cn(x.attendee)}:mailto:${x.attendee.email}`,
    `STATUS:${cancel ? "CANCELLED" : "CONFIRMED"}`,
    `CLASS:${x.private ? "PRIVATE" : "PUBLIC"}`,
    "TRANSP:OPAQUE",
    // Outlook: busy, and let the attendee propose a new time.
    "X-MICROSOFT-CDO-BUSYSTATUS:BUSY",
    "X-MICROSOFT-CDO-INTENDEDSTATUS:BUSY",
    "X-MICROSOFT-DISALLOW-COUNTER:FALSE",
    ...(cancel ? [] : ["BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Training", "TRIGGER:-PT15M", "END:VALARM"]),
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(foldLine).join("\r\n") + "\r\n";
}

// ---------- parsing answers ----------

export type ParsedIcs = {
  method: string | null;
  uid: string | null;
  sequence: number | null;
  start: Date | null;
  end: Date | null;
  partstat: string | null;
  attendee: string | null;
  comment: string | null;
};

/** Unfold, then split "NAME;PARAMS:VALUE" lines. */
function contentLines(text: string): { name: string; params: Record<string, string>; value: string }[] {
  const unfolded = text.replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "");
  const out: { name: string; params: Record<string, string>; value: string }[] = [];
  for (const raw of unfolded.split("\n")) {
    if (!raw.trim()) continue;
    // The value starts at the first colon outside a quoted parameter.
    let q = false;
    let i = 0;
    for (; i < raw.length; i++) {
      if (raw[i] === '"') q = !q;
      else if (raw[i] === ":" && !q) break;
    }
    if (i >= raw.length) continue;
    const head = raw.slice(0, i);
    const value = raw.slice(i + 1);
    const [name, ...ps] = head.split(";");
    const params: Record<string, string> = {};
    for (const p of ps) {
      const k = p.indexOf("=");
      if (k > 0) params[p.slice(0, k).toUpperCase()] = p.slice(k + 1).replace(/^"|"$/g, "");
    }
    out.push({ name: name.toUpperCase(), params, value });
  }
  return out;
}

const WIN_TZ: Record<string, string> = {
  "Romance Standard Time": "Europe/Brussels",
  "W. Europe Standard Time": "Europe/Berlin",
  "GMT Standard Time": "Europe/London",
  "Central Europe Standard Time": "Europe/Budapest",
  "UTC": "UTC",
};

/** A DATE-TIME value: UTC (Z), with a TZID (IANA, or the Windows names Outlook uses), or floating (read in `fallbackTz`). */
export function parseIcsDate(value: string, tzid: string | undefined, fallbackTz: string): Date | null {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(value.trim());
  if (!m) return null;
  const [, y, mo, d, h = "00", mi = "00", s = "00", z] = m;
  if (z) return new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi, +s));
  const tz = tzid ? (WIN_TZ[tzid] ?? (isIana(tzid) ? tzid : fallbackTz)) : fallbackTz;
  return zoned(`${y}-${mo}-${d}`, `${h}:${mi}:${s}`, tz);
}

function isIana(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Local wall time in a zone → instant. */
export function zoned(date: string, time: string, timeZone: string): Date {
  const t = time.length === 5 ? `${time}:00` : time;
  const guess = new Date(`${date}T${t}Z`);
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(guess);
  const g = (k: string) => Number(parts.find((p) => p.type === k)?.value);
  const shown = Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute"), g("second"));
  return new Date(guess.getTime() - (shown - guess.getTime()));
}

/** The first VEVENT of an iTIP message (REPLY, COUNTER, …). */
export function parseIcs(text: string, fallbackTz = "Europe/Brussels"): ParsedIcs {
  const lines = contentLines(text);
  const r: ParsedIcs = { method: null, uid: null, sequence: null, start: null, end: null, partstat: null, attendee: null, comment: null };
  let inEvent = false;
  let seenEvent = false;
  for (const l of lines) {
    if (l.name === "METHOD" && !r.method) r.method = l.value.trim().toUpperCase();
    if (l.name === "BEGIN" && l.value.trim().toUpperCase() === "VEVENT") {
      if (seenEvent) break;
      inEvent = seenEvent = true;
      continue;
    }
    if (l.name === "END" && l.value.trim().toUpperCase() === "VEVENT") {
      inEvent = false;
      continue;
    }
    if (!inEvent) continue;
    if (l.name === "UID") r.uid = l.value.trim();
    else if (l.name === "SEQUENCE") r.sequence = Number(l.value) || 0;
    else if (l.name === "DTSTART") r.start = parseIcsDate(l.value, l.params.TZID, fallbackTz);
    else if (l.name === "DTEND") r.end = parseIcsDate(l.value, l.params.TZID, fallbackTz);
    else if (l.name === "ATTENDEE" && !r.attendee) {
      r.attendee = l.value.replace(/^mailto:/i, "").trim().toLowerCase();
      r.partstat = (l.params.PARTSTAT ?? null)?.toUpperCase() ?? null;
    } else if (l.name === "COMMENT") r.comment = l.value.replace(/\\n/g, "\n").replace(/\\([,;\\])/g, "$1");
  }
  return r;
}
