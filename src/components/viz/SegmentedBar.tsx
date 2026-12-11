// Tall segmented bar: one whole split into parts (<=6). Shares printed inside
// each block when they fit; the legend names the parts in block order.
export function SegmentedBar({ parts, label }: { parts: { key: string; label: string; color: string; value: number; text: string }[]; label: string }) {
  const total = parts.reduce((a, p) => a + p.value, 0);
  if (total <= 0) return null;
  const shown = parts.filter((p) => p.value > 0);
  return (
    <figure style={{ margin: 0 }}>
      <div className="seg" role="img" aria-label={`${label}: ${shown.map((p) => `${p.label} ${p.text}, ${Math.round((p.value / total) * 100)}%`).join("; ")}`}>
        {shown.map((p) => {
          const pct = (p.value / total) * 100;
          return (
            <div key={p.key} style={{ width: `${pct}%`, background: p.color }} title={`${p.label}: ${p.text} (${Math.round(pct)}%)`}>
              {pct >= 9 ? `${Math.round(pct)}%` : ""}
            </div>
          );
        })}
      </div>
      <div className="viz-legend" style={{ marginTop: 8 }}>
        {shown.map((p) => (
          <span key={p.key}><span className="key box" style={{ background: p.color }} />{p.label} {p.text}</span>
        ))}
      </div>
    </figure>
  );
}
