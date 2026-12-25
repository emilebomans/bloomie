// Readiness v2: one score for the morning, built from parts you can see.
// Garmin's overnight data (HRV against your normal band, resting HR against
// baseline, sleep), how you say you feel (the check-in), and training load
// (7-day over 28-day load, and form). Each part takes points off 100 and its
// share is saved, so Today can say why. Sickness makes the day red; pain
// caps it at amber.
//
// Bands: 70+ green (train as planned), 45–69 amber (trim), under 45 red (easy
// or rest). Starting values, tuned once a few weeks of check-ins exist.

import type { Readiness } from "./readiness.ts";

export type Checkin = {
  /** 1 very poor … 5 excellent */
  sleepQuality: number | null;
  /** 1 fresh … 5 exhausted */
  fatigue: number | null;
  /** 1 none … 5 very sore */
  soreness: number | null;
  /** 1 calm … 5 very stressed */
  stress: number | null;
  /** 1 very bad … 5 very good */
  mood: number | null;
  illness: boolean;
  pain: boolean;
};

export type ReadinessPart = { key: string; label: string; detail: string; points: number };
export type Readiness2 = { score: number; color: "green" | "amber" | "red"; parts: ReadinessPart[]; summary: string; checkedIn: boolean };

export const GREEN = 70;
export const AMBER = 45;

/** Sprint 17: more from the night. Breathing rate in sleep against your 30-night median, and Body Battery charged overnight. */
export type Overnight = { respDelta: number | null; respBaseline: number | null; bbCharged: number | null };
export const RESP_RISE = 1.0;
export const BB_LOW = 30;

export function readiness2(r: Readiness, load: { acwr: number | null; tsb: number | null }, c: Checkin | null, night: Overnight | null = null): Readiness2 {
  const parts: ReadinessPart[] = [];
  const add = (key: string, label: string, detail: string, points: number) => {
    if (points !== 0) parts.push({ key, label, detail, points });
  };

  // Overnight data
  if (r.hrv.status === "below") {
    const week = r.hrv.mean7 !== null && r.hrv.bandLow !== null && r.hrv.mean7 < r.hrv.bandLow;
    add("hrv", "HRV", `${Math.round(r.hrv.value as number)} ms, under your band of ${r.hrv.bandLow} to ${r.hrv.bandHigh}${week ? ", and the 7-day mean is too" : ""}`, week ? -30 : -20);
  }
  if (r.restingHr.delta !== null && r.restingHr.delta >= 5) add("rhr", "Resting HR", `${Math.round(r.restingHr.delta)} bpm above your 30-day baseline`, r.restingHr.delta >= 8 ? -20 : -12);
  if (r.sleepH !== null && r.sleepH < 7) {
    const m = Math.round(r.sleepH * 60);
    add("sleep", "Sleep", `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`, r.sleepH < 6 ? -15 : -6);
  }

  // Breathing rate in sleep: a rise of 1 breath a minute or more often comes before a cold (Sprint 17)
  if (night?.respDelta != null && night.respDelta >= RESP_RISE) {
    add("resp", "Breathing in sleep", `${night.respDelta.toFixed(1)} breaths a minute above your normal of ${night.respBaseline}`, night.respDelta >= 2 ? -15 : -8);
  }
  if (night?.bbCharged != null && night.bbCharged < BB_LOW) add("bb", "Body Battery", `charged only ${night.bbCharged} overnight`, -6);

  // How you feel
  if (c) {
    if (c.fatigue !== null && c.fatigue >= 4) add("fatigue", "Fatigue", c.fatigue === 5 ? "exhausted" : "tired", c.fatigue === 5 ? -15 : -8);
    if (c.soreness !== null && c.soreness >= 4) add("soreness", "Soreness", c.soreness === 5 ? "very sore" : "sore", c.soreness === 5 ? -12 : -6);
    if (c.sleepQuality !== null && c.sleepQuality <= 2) add("sleep_quality", "Sleep quality", c.sleepQuality === 1 ? "very poor" : "poor", c.sleepQuality === 1 ? -8 : -4);
    if (c.stress !== null && c.stress >= 4) add("stress", "Stress", c.stress === 5 ? "very stressed" : "stressed", c.stress === 5 ? -8 : -4);
    if (c.mood !== null && c.mood <= 2) add("mood", "Feeling", c.mood === 1 ? "very bad" : "bad", c.mood === 1 ? -8 : -4);
  }

  // Training load
  if (load.acwr !== null && load.acwr > 1.3) add("acwr", "Load ratio", `last 7 days at ${load.acwr.toFixed(2)}× your 28-day average`, load.acwr > 1.5 ? -15 : -8);
  if (load.tsb !== null && load.tsb < -25) add("form", "Form", `${Math.round(load.tsb)}`, load.tsb < -30 ? -10 : -5);

  let score = Math.max(0, 100 + parts.reduce((a, p) => a + p.points, 0));
  if (c?.illness) {
    parts.unshift({ key: "illness", label: "Sickness", detail: "logged today", points: 0 });
    score = Math.min(score, 20);
  } else if (c?.pain) {
    parts.unshift({ key: "pain", label: "Pain", detail: "logged today", points: 0 });
    score = Math.min(score, AMBER + 10);
  }
  const color = score >= GREEN ? "green" : score >= AMBER ? "amber" : "red";
  const worst = [...parts].sort((a, b) => a.points - b.points)[0];
  const summary =
    color === "green" ? "Ready to train as planned." : color === "amber" ? `Trim today (${worst ? `${worst.label}: ${worst.detail}` : "several small signals"}).` : `Easy or rest today (${worst ? `${worst.label}: ${worst.detail}` : "several signals"}).`;
  return { score: Math.round(score), color, parts, summary, checkedIn: c !== null };
}

/** Morning-rule flags from the check-in, in the same wording as the Garmin ones. */
export function checkinFlags(c: Checkin | null): string[] {
  if (!c) return [];
  const f: string[] = [];
  if (c.fatigue !== null && c.fatigue >= 4) f.push(c.fatigue === 5 ? "you feel exhausted" : "you feel tired");
  if (c.soreness !== null && c.soreness >= 4) f.push(c.soreness === 5 ? "you're very sore" : "you're sore");
  if (c.sleepQuality !== null && c.sleepQuality === 1) f.push("very poor sleep");
  return f;
}

/** 7-day over 28-day average daily load. */
export function acwr(daily: { date: string; tss: number }[], today: string): number | null {
  const by = new Map(daily.map((d) => [d.date, Number(d.tss)]));
  let a7 = 0;
  let a28 = 0;
  const t = Date.parse(`${today}T00:00:00Z`);
  for (let i = 0; i < 28; i++) {
    const d = new Date(t - i * 86_400_000).toISOString().slice(0, 10);
    const v = by.get(d) ?? 0;
    a28 += v;
    if (i < 7) a7 += v;
  }
  return a28 > 0 ? a7 / 7 / (a28 / 28) : null;
}
