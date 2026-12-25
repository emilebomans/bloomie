// Sprint 18: today's fuel on Overview: targets in one line and the next meal.
import Link from "next/link";
import type { NutritionDay } from "@/lib/data/nutrition-day.ts";
import { DAY_LABEL } from "@/engine/nutrition/targets.ts";
import { clock } from "@/engine/nutrition/timing.ts";

export function FuelCard({ d, nowMin }: { d: NutritionDay; nowMin: number }) {
  const t = d.targets;
  const next = d.schedule.find((s) => s.atMin >= nowMin - 15) ?? null;
  const meal = next && (next.slot === "lunch" || next.slot === "dinner") ? d.meals[next.slot].options[0] ?? null : null;
  return (
    <section className="panel" aria-label="Fuel today" style={{ marginTop: 16 }}>
      <div className="chart-head">
        <h3>Fuel</h3>
        <span className="small muted">{DAY_LABEL[t.kind]}</span>
      </div>
      <p className="small" style={{ margin: "0 0 6px" }}>
        <strong>{t.carbs.g} g</strong> carbs ({t.carbs.perKg} g/kg), <strong>{t.protein.g} g</strong> protein, {t.fluidsL} L fluids{d.weight.assumed ? <span className="muted"> (weight not set)</span> : null}.
      </p>
      {next ? (
        <p className="small" style={{ margin: 0 }}>
          Next, {clock(next.atMin)}: <strong>{next.title}</strong>
          {meal ? <> — {meal.dish.name} <span className={`rate r-${meal.rating}`}>{meal.rating}</span></> : <span className="muted"> {next.detail}</span>}
        </p>
      ) : null}
      <p className="small" style={{ margin: "8px 0 0" }}><Link href="/nutrition">What to eat or order</Link></p>
    </section>
  );
}
