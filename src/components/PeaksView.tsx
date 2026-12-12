import Link from "next/link";
import { DISTANCE_PEAKS, DURATION_PEAKS, PEAK_WINDOWS, top3, type Effort, type PeakCategory } from "@/engine/shared/analytics.ts";
import { fmtDayShort, fmtDuration, fmtPace } from "@/engine/shared/format.ts";

export function Medal({ rank }: { rank: 1 | 2 | 3 }) {
  return <span className={`medal m${rank}`} aria-label={["First", "Second", "Third"][rank - 1]}>{rank}</span>;
}

export function PeaksView({ efforts, today }: { efforts: Map<string, Effort[]>; today: string }) {
  const section = (title: string, intro: string, cats: PeakCategory[]) => (
    <>
      <h2>{title}</h2>
      <p className="muted small">{intro}</p>
      <div className="panel table-wrap">
        <table>
          <thead>
            <tr>
              <th>Effort</th>
              {PEAK_WINDOWS.map((w) => <th key={w.key} style={{ textAlign: "left" }}>{w.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {cats.map((c) => {
              const list = efforts.get(c.key) ?? [];
              if (!list.length) return null;
              return (
                <tr key={c.key}>
                  <td style={{ verticalAlign: "top", fontWeight: 650 }}>{c.label}</td>
                  {PEAK_WINDOWS.map((w) => (
                    <td key={w.key} style={{ textAlign: "left", verticalAlign: "top" }}>
                      {top3(list, today, w.days).map(({ effort, rank }) => (
                        <div key={effort.activityId} className="row" style={{ gap: 8, flexWrap: "nowrap", marginBottom: 4 }}>
                          <Medal rank={rank} />
                          <Link href={`/activity/${effort.activityId}`} style={{ textDecoration: "none" }}>
                            <strong>{c.kind === "distance" ? fmtDuration(effort.seconds) : `${(effort.metres / 1000).toFixed(2)} km`}</strong>{" "}
                            <span className="muted small">{fmtPace(effort.metres / effort.seconds)}/km, {fmtDayShort(effort.date)}</span>
                          </Link>
                        </div>
                      ))}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
  const anyDuration = DURATION_PEAKS.some((c) => (efforts.get(c.key) ?? []).length);
  return (
    <main>
      <div className="page-head">
        <div>
          <h1>Peak performances</h1>
          <p className="muted sub">Your fastest efforts, ranked. Medals go to the top three in each period.</p>
        </div>
      </div>
      {section("By distance", "Fastest split within any run, as recorded by Garmin (from Sep 2024).", DISTANCE_PEAKS)}
      {anyDuration ? (
        section("By duration", "Furthest distance covered in that time, on flat ground, from the second-by-second file.", DURATION_PEAKS)
      ) : (
        <>
          <h2>By duration</h2>
          <p className="notice">Duration bests appear once runs with .FIT files are loaded (npm run backfill without --no-files).</p>
        </>
      )}
    </main>
  );
}
