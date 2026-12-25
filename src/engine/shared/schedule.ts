// When Bloomie fetches and thinks (Sprint 22). The times live in vercel.json,
// in Brussels time; this holds the rules the jobs share. Pure.
import { addDays, daysBetween } from "../metrics/dates.ts";

export const LIGHT_DAYS = 2;
export const NIGHT_DAYS = 14;
const MAX_GAP_DAYS = 60;

/**
 * First day to ask Garmin for: a few days back, for late uploads and edits, or
 * further when the last good sync is older than that, so a gap closes by itself.
 */
export function windowStart(today: string, days: number, lastOkDay: string | null): string {
  const usual = addDays(today, -days);
  if (!lastOkDay) return addDays(today, -MAX_GAP_DAYS);
  const afterGap = addDays(lastOkDay, -1);
  if (afterGap >= usual) return usual;
  return daysBetween(afterGap, today) > MAX_GAP_DAYS ? addDays(today, -MAX_GAP_DAYS) : afterGap;
}

/** The day's coach note waits for last night's HRV or sleep, but not past 11:00. */
export const noteReady = (hour: number, nightIn: boolean) => nightIn || hour >= 11;
