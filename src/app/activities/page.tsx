// Activities: every session, newest first, with search, sport and date
// filters, totals for what's shown, and PR badges. Each opens the activity page.
import Link from "next/link";
import { createClient } from "@/lib/supabase/server.ts";
import { todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { selectAll } from "@/lib/data/load.ts";
import { loadEfforts } from "@/lib/data/peaks.ts";
import { DISTANCE_PEAKS, DURATION_PEAKS } from "@/engine/shared/analytics.ts";
import { FAMILY_LABEL, sportFamily, sportLabel, type SportFamily } from "@/engine/shared/sports.ts";
import { FAMILIES } from "@/engine/load/series.ts";
import { fmtDayShort, fmtDuration, fmtHours, fmtKm, fmtNum } from "@/engine/shared/format.ts";
import { badgesByActivity, filterActivities, LIST_RANGES, pageOf, totals, type ListActivity } from "@/engine/shared/activity-list.ts";

export const dynamic = "force-dynamic";

const MEDAL = { 1: "🥇", 2: "🥈", 3: "🥉" } as const;

export default async function ActivitiesPage({ searchParams }: { searchParams: Promise<{ q?: string; sport?: string; range?: string; page?: string }> }) {
  const sp = await searchParams;
  const today = todayIso(TIME_ZONE);
  const q = (sp.q ?? "").slice(0, 80);
  const family = FAMILIES.includes(sp.sport as SportFamily) ? (sp.sport as SportFamily) : null;
  const range = LIST_RANGES.some((r) => r.key === sp.range) ? (sp.range as string) : "90";
  const db = await createClient();
  const [all, efforts] = await Promise.all([
    selectAll(db, "activities", "id, local_date, start_time, name, sport, duration_s, distance_m, tss, avg_hr, elevation_gain_m, source", (x) => x.order("local_date", { ascending: false })) as Promise<ListActivity[]>,
    loadEfforts(db).catch(() => new Map()),
  ]);
  const present = FAMILIES.filter((f) => all.some((a) => sportFamily(a.sport) === f));
  const shown = filterActivities(all, { q, family, range, today });
  const t = totals(shown);
  const pg = pageOf(shown, Number(sp.page ?? 1));
  const badges = badgesByActivity(efforts, [...DISTANCE_PEAKS, ...DURATION_PEAKS], today);
  const href = (o: Record<string, string | null>) => {
    const p = new URLSearchParams();
    const v = { q: q || null, sport: family, range: range === "90" ? null : range, ...o };
    for (const [k, x] of Object.entries(v)) if (x) p.set(k, x);
    const s = p.toString();
    return s ? `/activities?${s}` : "/activities";
  };

  return (
    <main>
      <div className="page-head">
        <div>
          <h1>Activities</h1>
          <p className="muted sub">Everything you've done, from Garmin and by hand. {all.length} in all.</p>
        </div>
        <Link className="button quiet" href={`/calendar/add?mode=done&date=${today}`}>Add one the watch missed</Link>
      </div>

      <form className="list-search" action="/activities" role="search">
        <label htmlFor="act-q" className="visually-hidden">Search activities</label>
        <input id="act-q" name="q" defaultValue={q} placeholder="Search by name, e.g. 'tempo' or 'Zwift'" type="search" />
        {family ? <input type="hidden" name="sport" value={family} /> : null}
        {range !== "90" ? <input type="hidden" name="range" value={range} /> : null}
        <button type="submit" className="quiet">Search</button>
      </form>
      <nav className="filters" aria-label="Sport">
        <Link href={href({ sport: null, page: null })} aria-current={!family ? "true" : undefined}>All sports</Link>
        {present.map((f) => (
          <Link key={f} href={href({ sport: f, page: null })} aria-current={family === f ? "true" : undefined}>{FAMILY_LABEL[f]}</Link>
        ))}
      </nav>
      <nav className="filters" aria-label="Date range">
        {LIST_RANGES.map((r) => (
          <Link key={r.key} href={href({ range: r.key === "90" ? null : r.key, page: null })} aria-current={range === r.key ? "true" : undefined}>{r.label}</Link>
        ))}
      </nav>

      <div className="tiles" style={{ marginBottom: 16 }}>
        <div className="stat"><div className="k">Sessions</div><div className="v">{t.count}</div></div>
        <div className="stat"><div className="k">Time</div><div className="v">{fmtHours(t.seconds)}</div></div>
        <div className="stat"><div className="k">Distance</div><div className="v">{fmtNum(t.metres / 1000)}<small>km</small></div></div>
        <div className="stat"><div className="k">TSS</div><div className="v">{fmtNum(t.tss)}</div></div>
        <div className="stat"><div className="k">Climb</div><div className="v">{fmtNum(t.climb)}<small>m</small></div></div>
      </div>

      {pg.rows.length ? (
        <div className="panel table-wrap">
          <table className="act-table">
            <thead>
              <tr><th style={{ textAlign: "left" }}>Date</th><th style={{ textAlign: "left" }}>Activity</th><th>Time</th><th>Distance</th><th>TSS</th><th>Avg HR</th></tr>
            </thead>
            <tbody>
              {pg.rows.map((a) => {
                const fam = sportFamily(a.sport);
                const b = badges.get(a.id) ?? [];
                return (
                  <tr key={a.id}>
                    <td style={{ textAlign: "left" }}>{fmtDayShort(a.local_date)}</td>
                    <td style={{ textAlign: "left", whiteSpace: "normal" }}>
                      <span className={`sport-dot ${fam}`} aria-hidden="true" />
                      <Link href={`/activity/${a.id}`}>{a.name ?? sportLabel(a.sport)}</Link>
                      {a.source === "manual" ? <span className="small muted" title="Added by hand"> ✎</span> : null}
                      {b.length ? (
                        <span className="pr-badges">
                          {b.slice(0, 3).map((x) => (
                            <span key={x.category} className={`pr r${x.rank}`} title={`${x.category}: ${x.rank === 1 ? "best" : x.rank === 2 ? "2nd best" : "3rd best"}, ${x.window.toLowerCase()}`}>
                              {MEDAL[x.rank]} {x.category}
                            </span>
                          ))}
                        </span>
                      ) : null}
                    </td>
                    <td>{fmtDuration(a.duration_s)}</td>
                    <td>{a.distance_m ? fmtKm(Number(a.distance_m)) : ""}</td>
                    <td>{a.tss ? fmtNum(Number(a.tss)) : ""}</td>
                    <td>{a.avg_hr ? fmtNum(Number(a.avg_hr)) : ""}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="muted">Nothing matches. Try a longer date range or another sport.</p>
      )}

      {pg.pages > 1 ? (
        <nav className="pager" aria-label="Pages">
          {pg.page > 1 ? <Link href={href({ page: String(pg.page - 1) })}>← Newer</Link> : <span />}
          <span className="small muted">Page {pg.page} of {pg.pages}</span>
          {pg.page < pg.pages ? <Link href={href({ page: String(pg.page + 1) })}>Older →</Link> : <span />}
        </nav>
      ) : null}
    </main>
  );
}
