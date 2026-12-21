import type React from "react";
import Link from "next/link";
import { addDays } from "@/engine/metrics/dates.ts";
import { fmtDayLong, num } from "@/engine/shared/format.ts";
import { readinessFor, type HealthDay } from "@/engine/metrics/readiness.ts";
import { BandBars } from "@/components/Charts.tsx";

export type Health = { date: string; hrv_ms: number | null; hrv_weekly_ms: number | null; resting_hr: number | null; sleep_h: number | null; sleep_score: number | null; stress_avg: number | null; raw: Record<string, any> };
export type Log = { sleep_quality: number | null; fatigue: number | null; soreness: number | null; stress: number | null; mood: number | null; work_load: number | null; weight_kg: number | null; illness: boolean; pain: boolean; notes: string | null };

const SCALES: { name: keyof Log; label: string; low: string; high: string }[] = [
  { name: "sleep_quality", label: "Sleep quality", low: "Very poor", high: "Excellent" },
  { name: "mood", label: "Overall feeling", low: "Very bad", high: "Very good" },
  { name: "fatigue", label: "Fatigue", low: "Fresh", high: "Exhausted" },
  { name: "soreness", label: "Soreness", low: "None", high: "Very sore" },
  { name: "stress", label: "Stress", low: "Calm", high: "Very stressed" },
  { name: "work_load", label: "Work day load", low: "Light", high: "Very heavy" },
];

export type MetricsData = {
  date: string;
  today: string;
  rows: Health[];
  log: Log | null;
  saved: boolean;
  action: (formData: FormData) => void | Promise<void>;
  /** Sprint 17: the day's steps, calories, intensity minutes, Body Battery and breathing, and the 90-day trends. */
  ext?: DayExt | null;
  trends?: React.ReactNode;
};

export type DayExt = {
  steps: number | null;
  floors: number | null;
  active_kcal: number | null;
  im_moderate: number | null;
  im_vigorous: number | null;
  bb_charged: number | null;
  nap_s: number | null;
  resp_sleep: number | null;
  resp_avg: number | null;
  respBaseline: number | null;
  respDelta: number | null;
};

export function MetricsView({ date, today, rows, log, saved, action, ext = null, trends = null }: MetricsData) {
  const h = rows.find((r) => r.date === date) ?? null;

  // HRV chart: last 30 days, each day with its own 60-day normal band and 7-day mean,
  // computed exactly as the Today screen does.
  const history: HealthDay[] = rows.map((r) => ({ date: r.date, hrvMs: num(r.hrv_ms), restingHr: num(r.resting_hr), sleepH: num(r.sleep_h) }));
  const chartDates = Array.from({ length: 30 }, (_, i) => addDays(date, i - 29));
  const ready = chartDates.map((d) => readinessFor(d, history));
  const values = ready.map((r) => r.hrv.value);
  const mean7 = ready.map((r) => r.hrv.mean7);
  const bands = ready.map((r) => (r.hrv.bandLow !== null && r.hrv.bandHigh !== null ? { low: r.hrv.bandLow, high: r.hrv.bandHigh } : null));

  const sleep = h?.raw?.sleep ?? {};
  const dto = sleep.dailySleepDTO ?? sleep;
  const stage = (k: string) => (num(dto?.[k]) ? (Number(dto[k]) / 3600).toFixed(1) : null);
  const bb = h?.raw?.summary?.bodyBattery;

  return (
    <main className="narrow">
      <div className="page-head">
        <div>
          <h1>{fmtDayLong(date)}</h1>
        </div>
        <div className="row">
          <Link className="button quiet" href={`/metrics/${addDays(date, -1)}`}>Previous day</Link>
          {date < today ? <Link className="button quiet" href={`/metrics/${addDays(date, 1)}`}>Next day</Link> : null}
        </div>
      </div>

      <section className="panel" aria-label="Garmin">
        <h3>From your watch</h3>
        {h ? (
          <div className="stats">
            <Stat k="Sleep" v={h.sleep_h ? Number(h.sleep_h).toFixed(1) : ""} unit="h" warn={h.sleep_h !== null && Number(h.sleep_h) < 6} />
            <Stat k="Deep" v={stage("deepSleepSeconds") ?? ""} unit="h" />
            <Stat k="Light" v={stage("lightSleepSeconds") ?? ""} unit="h" />
            <Stat k="REM" v={stage("remSleepSeconds") ?? ""} unit="h" />
            <Stat k="Awake" v={stage("awakeSleepSeconds") ?? ""} unit="h" />
            <Stat k="Sleep score" v={h.sleep_score ? String(Math.round(Number(h.sleep_score))) : ""} />
            <Stat k="HRV" v={h.hrv_ms ? String(Math.round(Number(h.hrv_ms))) : ""} unit="ms" />
            <Stat k="Resting HR" v={h.resting_hr ? String(Math.round(Number(h.resting_hr))) : ""} unit="bpm" />
            <Stat k="Stress" v={h.stress_avg ? String(Math.round(Number(h.stress_avg))) : ""} unit="avg" />
            {bb ? <Stat k="Body battery" v={`${bb.minValue ?? "?"} to ${bb.maxValue ?? "?"}`} /> : null}
            {ext?.bb_charged != null ? <Stat k="Charged overnight" v={String(ext.bb_charged)} warn={ext.bb_charged < 30} /> : null}
            {ext?.resp_sleep != null ? <Stat k="Breathing in sleep" v={ext.resp_sleep.toFixed(1)} unit={ext.respBaseline !== null ? `/min (normal ${ext.respBaseline})` : "/min"} warn={(ext.respDelta ?? 0) >= 1} /> : null}
            {ext?.steps != null ? <Stat k="Steps" v={ext.steps.toLocaleString("en-GB")} /> : null}
            {ext?.floors ? <Stat k="Floors" v={String(ext.floors)} /> : null}
            {ext?.active_kcal != null ? <Stat k="Active calories" v={String(ext.active_kcal)} unit="kcal" /> : null}
            {ext && (ext.im_moderate || ext.im_vigorous) ? <Stat k="Intensity minutes" v={String((ext.im_moderate ?? 0) + 2 * (ext.im_vigorous ?? 0))} unit={`(${ext.im_vigorous ?? 0} vigorous)`} /> : null}
            {ext?.nap_s ? <Stat k="Nap" v={String(Math.round(ext.nap_s / 60))} unit="min" /> : null}
          </div>
        ) : (
          <p className="muted">No watch data for this day yet.</p>
        )}
        <div style={{ marginTop: 16 }}>
          <BandBars
            title="HRV over the last 30 days (ms)"
            dates={chartDates}
            values={values}
            mean={mean7}
            bandLow={bands.map((b) => b?.low ?? null)}
            bandHigh={bands.map((b) => b?.high ?? null)}
            highlight={date}
            format={(v) => v.toFixed(0)}
          />
        </div>
      </section>

      {trends}

      <form action={action} className="panel">
        <input type="hidden" name="date" value={date} />
        <h3>How you are</h3>
        {saved ? <p className="saved" role="status">Saved</p> : null}
        {SCALES.map((s) => (
          <fieldset key={s.name} className="field" style={{ border: 0, padding: 0, margin: "0 0 14px" }}>
            <legend className="small muted" style={{ marginBottom: 6 }}>{s.label}</legend>
            <div className="rating">
              {[1, 2, 3, 4, 5].map((v) => (
                <label key={v}>
                  <input type="radio" name={s.name} value={v} defaultChecked={log?.[s.name] === v} />
                  <span>{v}</span>
                </label>
              ))}
            </div>
            <div className="scale-ends" style={{ marginTop: 4 }}><span>{s.low}</span><span>{s.high}</span></div>
          </fieldset>
        ))}
        <div className="row" style={{ marginBottom: 14 }}>
          <label className="row" style={{ gap: 6, color: "var(--ink)", fontSize: 15 }}>
            <input type="checkbox" name="illness" defaultChecked={log?.illness ?? false} style={{ width: "auto" }} /> Sick
          </label>
          <label className="row" style={{ gap: 6, color: "var(--ink)", fontSize: 15 }}>
            <input type="checkbox" name="pain" defaultChecked={log?.pain ?? false} style={{ width: "auto" }} /> Injury or pain
          </label>
        </div>
        <div className="field" style={{ maxWidth: 160 }}>
          <label htmlFor="weight_kg">Weight (kg)</label>
          <input id="weight_kg" name="weight_kg" inputMode="decimal" defaultValue={log?.weight_kg ?? ""} />
        </div>
        <div className="field">
          <label htmlFor="notes">Note</label>
          <textarea id="notes" name="notes" defaultValue={log?.notes ?? ""} />
        </div>
        <button type="submit">Save</button>
        <p className="small muted" style={{ marginTop: 10 }}>Sick or injured turns off intensity in the plan until you clear it.</p>
      </form>
    </main>
  );
}

function Stat({ k, v, unit, warn }: { k: string; v: string; unit?: string; warn?: boolean }) {
  if (!v) return null;
  return (
    <div className={`stat${warn ? " warn" : ""}`}>
      <div className="k">{k}</div>
      <div className="v">{v}{unit ? <small>{unit}</small> : null}</div>
    </div>
  );
}
