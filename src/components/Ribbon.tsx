import type { Split } from "@/engine/shared/intensity.ts";
import { fmtHours } from "@/engine/shared/format.ts";

export function Ribbon({ split, tall, label }: { split: Split; tall?: boolean; label?: boolean }) {
  const total = split.easy + split.threshold + split.hard;
  if (total <= 0) return null;
  const pct = (x: number) => `${((x / total) * 100).toFixed(1)}%`;
  const title = `Easy ${fmtHours(split.easy)}, threshold ${fmtHours(split.threshold)}, hard ${fmtHours(split.hard)}`;
  return (
    <>
      <div className={`ribbon${tall ? " tall" : ""}`} role="img" aria-label={title} title={title}>
        <span className="easy" style={{ width: pct(split.easy) }} />
        <span className="threshold" style={{ width: pct(split.threshold) }} />
        <span className="hard" style={{ width: pct(split.hard) }} />
      </div>
      {label ? (
        <div className="legend" style={{ marginTop: 6 }}>
          <span><i style={{ background: "var(--easy)" }} />Easy {pct(split.easy)}</span>
          <span><i style={{ background: "var(--threshold)" }} />Threshold {pct(split.threshold)}</span>
          <span><i style={{ background: "var(--hard)" }} />Hard {pct(split.hard)}</span>
        </div>
      ) : null}
    </>
  );
}
