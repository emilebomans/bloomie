// Time split into the three Norwegian-method bands, from lap average heart rates.
//   easy:      below LT1 HR
//   threshold: LT1 HR up to LTHR (roughly 2 to 3.5 mmol/L)
//   hard:      above LTHR
// Lap averages blur short intervals, so this is a session-level picture, not a
// second-by-second one. Without an LT1 HR, 88% of LTHR is used as a stand-in.

export type Split = { easy: number; threshold: number; hard: number };

export function lt1HrOrDefault(lthr: number, lt1Hr: number | null | undefined): number {
  return lt1Hr && lt1Hr > 0 ? lt1Hr : Math.round(lthr * 0.88);
}

export function intensitySplit(laps: { duration_s: number | null; avg_hr: number | null }[], lthr: number, lt1Hr: number): Split {
  const out: Split = { easy: 0, threshold: 0, hard: 0 };
  for (const l of laps) {
    const d = Number(l.duration_s ?? 0);
    const hr = l.avg_hr === null ? null : Number(l.avg_hr);
    if (d <= 0 || hr === null) continue;
    if (hr < lt1Hr) out.easy += d;
    else if (hr <= lthr) out.threshold += d;
    else out.hard += d;
  }
  return out;
}

export function addSplit(a: Split, b: Split): Split {
  return { easy: a.easy + b.easy, threshold: a.threshold + b.threshold, hard: a.hard + b.hard };
}

export function splitTotal(s: Split): number {
  return s.easy + s.threshold + s.hard;
}
