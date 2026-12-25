// What the coach learns from behaviour, as facts you confirm before they're
// used. Each fact has a stable key, so a fact found again isn't suggested twice.
//
//   Decline patterns   a weekday (or its evening) where 3 or more planned
//                      sessions in the last 8 weeks were skipped or missed, and
//                      at least half of that day's sessions → "avoid" fact,
//                      which the plan then respects once you confirm it.
//                      A session type skipped 3+ times and over 60% → note.
//   RPE calibration    easy runs rated 5+ on average (4+ ratings), or threshold
//                      sessions 8+ → note.
//   HRV response       HRV the morning after long runs against the 7-day mean
//                      before them, 4+ long runs, 8% or more down → note.
//   Experiments        finished experiments with a clear change (|d| ≥ 0.5).

export type FactKind = "avoid" | "preference" | "constraint" | "response" | "calibration" | "goal" | "other";
export type Avoid = { weekday: number; slot: "pm" | "any" };
export type FactDraft = { key: string; kind: FactKind; text: string; evidence: string; data: { avoid?: Avoid } | null };

export type PastSession = { date: string; slot: "am" | "pm" | "single"; type: string; outcome: "done" | "skipped" | "missed" };
export type RatedSession = { date: string; type: string; rpe: number };
export type Experiment = { title: string; verdict: string; d: number | null; endedOn: string };

export const WEEKDAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const dow = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();

export function extractFacts(x: {
  sessions: PastSession[];
  rated?: RatedSession[];
  hrvAfterLong?: { date: string; hrv: number; baseline: number }[];
  experiments?: Experiment[];
}): FactDraft[] {
  const out: FactDraft[] = [];
  const s = x.sessions.filter((p) => p.type !== "rest");

  // Decline patterns by weekday, and by weekday evening.
  for (let d = 0; d < 7; d++) {
    const day = s.filter((p) => dow(p.date) === d);
    const evening = day.filter((p) => p.slot === "pm");
    const declined = (xs: PastSession[]) => xs.filter((p) => p.outcome !== "done");
    const ev = declined(evening);
    if (ev.length >= 3 && ev.length / evening.length >= 0.5) {
      out.push({ key: `avoid:${d}:pm`, kind: "avoid", text: `Avoid ${WEEKDAY[d]} evening sessions`, evidence: `${ev.length} of ${evening.length} ${WEEKDAY[d]} evening sessions in the last 8 weeks were skipped or missed (${ev.map((p) => p.date).join(", ")}).`, data: { avoid: { weekday: d, slot: "pm" } } });
      continue;
    }
    const dd = declined(day);
    if (dd.length >= 3 && dd.length / day.length >= 0.5) {
      out.push({ key: `avoid:${d}:any`, kind: "avoid", text: `Avoid training on ${WEEKDAY[d]}s`, evidence: `${dd.length} of ${day.length} ${WEEKDAY[d]} sessions in the last 8 weeks were skipped or missed (${dd.map((p) => p.date).join(", ")}).`, data: { avoid: { weekday: d, slot: "any" } } });
    }
  }

  // By session type.
  for (const t of [...new Set(s.map((p) => p.type))]) {
    const all = s.filter((p) => p.type === t);
    const no = all.filter((p) => p.outcome !== "done");
    if (no.length >= 3 && no.length / all.length > 0.6) out.push({ key: `skips:${t}`, kind: "preference", text: `You skip most ${t} sessions`, evidence: `${no.length} of ${all.length} planned ${t} sessions in the last 8 weeks weren't done.`, data: null });
  }

  // RPE calibration.
  const rated = x.rated ?? [];
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const easy = rated.filter((r) => r.type === "easy" || r.type === "strides" || r.type === "long");
  if (easy.length >= 4 && mean(easy.map((r) => r.rpe)) >= 5) out.push({ key: "rpe:easy", kind: "calibration", text: `Your easy runs feel harder than easy (average RPE ${mean(easy.map((r) => r.rpe)).toFixed(1)})`, evidence: `${easy.length} easy or long runs rated; easy should feel 2–4.`, data: null });
  const thr = rated.filter((r) => r.type === "threshold");
  if (thr.length >= 4 && mean(thr.map((r) => r.rpe)) >= 8) out.push({ key: "rpe:threshold", kind: "calibration", text: `Threshold sessions feel very hard to you (average RPE ${mean(thr.map((r) => r.rpe)).toFixed(1)})`, evidence: `${thr.length} threshold sessions rated; controlled threshold should feel about 6.`, data: null });

  // HRV after long runs.
  const h = x.hrvAfterLong ?? [];
  if (h.length >= 4) {
    const drop = mean(h.map((p) => (p.baseline - p.hrv) / p.baseline)) * 100;
    if (drop >= 8) out.push({ key: "hrv:long", kind: "response", text: `Your HRV drops about ${Math.round(drop)}% the morning after a long run`, evidence: `${h.length} long runs, HRV next morning against the 7-day mean before.`, data: null });
  }

  for (const e of x.experiments ?? []) {
    if (e.d !== null && Math.abs(e.d) >= 0.5) out.push({ key: `exp:${e.title}:${e.endedOn}`, kind: "response", text: `${e.title}: ${e.verdict}`, evidence: `Experiment ended ${e.endedOn}, effect size d = ${e.d.toFixed(2)}.`, data: null });
  }
  return out;
}

/** The facts for the coach's context, confirmed ones only, newest first, within a character budget. */
export function factsForPrompt(facts: { text: string; kind: string; confirmed: boolean }[], maxChars = 1500): string {
  const lines: string[] = [];
  let n = 0;
  for (const f of facts.filter((x) => x.confirmed)) {
    const l = `- ${f.text} (${f.kind})`;
    if (n + l.length > maxChars) break;
    lines.push(l);
    n += l.length + 1;
  }
  return lines.length ? lines.join("\n") : "- (nothing confirmed yet)";
}
