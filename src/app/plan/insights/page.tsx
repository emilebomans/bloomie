// Insights: gaps in health and training against research targets, what to do,
// and how it went. Views: now, weekly review, monthly deep dive, experiments.
import Link from "next/link";
import { createClient } from "@/lib/supabase/server.ts";
import { todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { loadExperiments, loadInsightContext, loadResponses } from "@/lib/data/insights.ts";
import { evaluate, experimentResult, monthlyReview, weeklyReview } from "@/engine/insights/engine.ts";
import { NowView, WeekView, MonthView, ExperimentsView } from "@/components/insights/InsightsViews.tsx";
import { ForecastView } from "@/components/insights/ForecastView.tsx";
import { loadPredictions } from "@/lib/data/predict.ts";

export const dynamic = "force-dynamic";

const VIEWS = [
  { key: "now", label: "Now" },
  { key: "week", label: "Weekly review" },
  { key: "month", label: "Monthly" },
  { key: "experiments", label: "Experiments" },
  { key: "forecast", label: "Forecast" },
];

export default async function InsightsPage({ searchParams }: { searchParams: Promise<{ view?: string; saved?: string; error?: string }> }) {
  const { view: v, saved, error } = await searchParams;
  const view = VIEWS.some((x) => x.key === v) ? (v as string) : "now";
  const today = todayIso(TIME_ZONE);
  const db = await createClient();
  const [ctx, responses, experiments, goals] = await Promise.all([
    loadInsightContext(db, today),
    loadResponses(db),
    loadExperiments(db),
    db.from("goals").select("measure_key").eq("status", "active"),
  ]);
  const goalKeys = new Set(((goals.data ?? []) as { measure_key: string | null }[]).map((g) => g.measure_key).filter((k): k is string => !!k));
  const ev = evaluate(ctx, responses);

  return (
    <main>
      <div className="page-head">
        <div>
          <h1>Insights</h1>
          <p className="muted sub">Where your health and training fall short of what the research recommends, and one small thing to do about each.</p>
        </div>
      </div>
      <nav className="filters" aria-label="Insights view">
        {VIEWS.map((x) => (
          <Link key={x.key} href={x.key === "now" ? "/plan/insights" : `/plan/insights?view=${x.key}`} aria-current={x.key === view ? "true" : undefined}>{x.label}</Link>
        ))}
      </nav>
      {saved ? <p className="saved" role="status">Saved.</p> : null}
      {view === "now" ? <NowView ev={ev} goalKeys={goalKeys} /> : null}
      {view === "week" ? <WeekView review={weeklyReview(ctx, ev)} today={today} /> : null}
      {view === "month" ? <MonthView rows={monthlyReview(ctx, ev)} today={today} /> : null}
      {view === "experiments" ? (
        <ExperimentsView today={today} error={error ?? null} items={experiments.map((e) => ({ e, result: experimentResult(ctx.days, e, today) }))} />
      ) : null}
      {view === "forecast" ? <ForecastView d={await loadPredictions(db, ctx)} today={today} /> : null}
      <p className="small muted" style={{ marginTop: 32 }}>
        Targets and sources are listed in docs/insights-research.md. They are starting values: Bloomie is not a doctor, and a persistent health concern needs one.
      </p>
    </main>
  );
}
