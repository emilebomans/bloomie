// Can this run's heart rate be trusted? From the file: which sensor recorded
// it, and whether the reading sat on the step rate, the way a wrist sensor
// does when it counts steps instead of beats ("cadence lock"). Pure.

export type HrSensor = "strap" | "wrist" | "unknown";
export type HrCheck = {
  sensor: HrSensor;
  /** Share of running time (0–1) with heart rate glued to cadence; null when there is too little to judge. */
  lockShare: number | null;
  /** Share of time over the easy ceiling. */
  overShare: number | null;
};
type Rec = { t: number; hr?: number | null; cadenceSpm?: number | null; speedMps?: number | null };
export type DeviceInfo = { sourceType?: unknown; antplusDeviceType?: unknown; bleDeviceType?: unknown; localDeviceType?: unknown };

/** A paired heart-rate device wins over the watch's own sensor, since the watch then records the strap. */
export function sensorFrom(devices: DeviceInfo[]): HrSensor {
  if (devices.some((d) => d.antplusDeviceType === "heartRate" || d.bleDeviceType === "heartRate")) return "strap";
  return devices.some((d) => d.localDeviceType === "whr") ? "wrist" : "unknown";
}

const WINDOW_S = 60;
const NEAR_BPM = 3;

/**
 * Lock is judged minute by minute: the two within 3 of each other for 90% of
 * the minute. Being close by chance happens (many people run at 160 steps and
 * 160 beats), so a verdict needs the share to be large; see LOCK_SUSPECT.
 */
export function hrCheck(records: Rec[], sensor: HrSensor, lt1: number): HrCheck {
  const moving = records.filter((r) => (r.hr ?? 0) > 60 && (r.speedMps ?? 0) > 1.5).sort((a, b) => a.t - b.t);
  const enough = moving.length >= 60;
  const over = enough ? moving.filter((r) => r.hr! > lt1).length / moving.length : null;
  const both = moving.filter((r) => (r.cadenceSpm ?? 0) > 120);
  if (both.length < 60 || both[both.length - 1].t - both[0].t < 10 * WINDOW_S) return { sensor, lockShare: null, overShare: over };
  let windows = 0;
  let locked = 0;
  for (let i = 0; i < both.length; ) {
    const end = both[i].t + WINDOW_S;
    let n = 0;
    let near = 0;
    for (; i < both.length && both[i].t < end; i++) {
      n++;
      if (Math.abs(both[i].hr! - both[i].cadenceSpm!) <= NEAR_BPM) near++;
    }
    if (n < 5) continue;
    windows++;
    if (near / n >= 0.9) locked++;
  }
  return { sensor, lockShare: windows >= 8 ? locked / windows : null, overShare: over };
}
/** From this share on, the reading is treated as suspect (never with a strap). */
export const LOCK_SUSPECT = 0.4;
