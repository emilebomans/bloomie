import type { ResponseReport } from "@/engine/predict/response.ts";

/** Performance → How you respond to training. The personal model shows only when it beat the standard one on runs it hadn't seen. */
export function ResponsePanel({ r }: { r: ResponseReport }) {
  return (
    <section className="panel" aria-label="How you respond to training" style={{ marginTop: 16 }}>
      <div className="chart-head">
        <h3>How you respond to training</h3>
        <span className="small muted">{r.markers} steady runs</span>
      </div>
      {r.status === "learning" ? (
        <p className="small muted" style={{ margin: 0 }}>{r.markers < r.need ? "Still learning: " : "No personal model yet. "}{r.reason} Fitness and fatigue keep the standard 42 and 7 days.</p>
      ) : r.status === "default-better" ? (
        <p className="small muted" style={{ margin: 0 }}>
          {r.reason} Tested on your last {Math.round(r.markers * 0.3)} runs: error {r.standard.testRmse.toFixed(3)} standard against {r.personal.testRmse.toFixed(3)} for your best fit ({r.personal.tau1} and {r.personal.tau2} days).
        </p>
      ) : (
        <>
          <div className="stats">
            <div className="stat"><div className="k">Fitness fades over</div><div className="v">{r.personal.tau1}<small> days</small></div><div className="small muted">standard 42</div></div>
            <div className="stat"><div className="k">Fatigue clears over</div><div className="v">{r.personal.tau2}<small> days</small></div><div className="small muted">standard 7</div></div>
            {r.peakDays ? <div className="stat"><div className="k">A session pays off most after</div><div className="v">{r.peakDays}<small> days</small></div><div className="small muted">net of fatigue</div></div> : null}
          </div>
          <ul className="small" style={{ margin: "8px 0 0" }}>
            {r.fatigueClearDays ? <li>A hard session leaves you worse off for about {r.fatigueClearDays} day{r.fatigueClearDays === 1 ? "" : "s"} before it starts to help.</li> : null}
            {r.taperDays ? <li>So a taper of about {r.taperDays} days of reduced load suits you before an A race.</li> : null}
            <li>It predicted your last {Math.round(r.markers * 0.3)} runs {r.improvementPct}% better than the standard model (R² {r.personal.r2Test.toFixed(2)} on runs it hadn&apos;t seen).</li>
          </ul>
        </>
      )}
      <p className="small muted" style={{ margin: "8px 0 0" }}>
        Performance here is aerobic efficiency on steady outdoor runs (metres a minute per beat above resting HR). Banister impulse-response model, checked out of sample (Busso 2003; Hellard et al. 2006).
      </p>
    </section>
  );
}
