# Coach and forecasts

## Coach (Sprint 6)

Code: `src/lib/coach/`, page `/coach`.

- **Models:** Gemini first, Groq as fallback, both through their free tiers and the OpenAI chat-completions format.
  - Keys: `GEMINI_API_KEY` (aistudio.google.com) and `GROQ_API_KEY` (console.groq.com) in Vercel.
  - Models: `gemini-3.8-flash` and `qwen/qwen3.8-27b` by default; change them with `GEMINI_MODEL`, `GROQ_MODEL`, and the order with `COACH_PROVIDERS`.
  - Fallback: a rate limit or error on one provider moves the rest of the reply to the next, even mid-reply. Gemini-only fields (thought signatures) are stripped before Groq sees the conversation. Each reply records which provider answered.
  - Privacy: on Gemini's free tier, Google may use what's sent (your health and training data) to improve its products.
  - Tool results are cut to 24,000 characters to stay inside free-tier token limits.
- **Reads, never writes.** Tools: `get_overview`, `get_plan`, `get_activities`, `get_health`, `get_insights`, `get_predictions`, `get_library`. They use your signed-in client, so row-level security applies.
- **Proposes.** `propose_change` (swap, move, skip or add one session) saves nothing. It runs the guard and, if the change passes, puts an Accept / Decline card under the reply.
- **Accept re-checks** the change against that moment's data, then writes it with the reason and keeps the original session, the same way the morning rules do.
- **Stored:** `chat_messages` holds each reply, its proposals and their status, which tools it called, and token usage. The last 16 messages are sent as history.

### The guard (`guard.ts`)

- Only planned sessions from today on, and dates up to 60 days ahead.
- Nothing harder while sickness or pain is logged today or yesterday.
- Nothing harder today when this morning has a recovery signal. With a strong signal (or two), no quality today at all. These use the morning rules' own thresholds.
- No quality sessions on back-to-back days. Two on one day only as a morning and afternoon double.
- At most 2 runs and 3 sessions a day.
- A week's planned running at most 110% of the plan's target. Without a plan, at most 120% of your last 4 weeks plus 30 min.

## Forecasts (Sprint 7)

Code: `src/engine/predict/`. Shown under Insights → Forecast, and read by the coach.

### Race predictions (`race.ts`)

Two routes, side by side. The central figure is their mean.

1. **Critical speed.** The CS model (time = (distance − D′) / CS) up to 5 km. For the marathon, 85% of CS, the average across 25,000 recreational marathoners (Smyth and Muniz-Pumares, 2020, MSSE 52:2637), with about 8% error. Between the two, the share of CS falls linearly with log distance.
2. **Best recent effort.** Your fastest 5K-or-longer split in the last 120 days at the nearest distance, scaled with Riegel's exponent 1.06 (Riegel, 1981).

The range widens from ±3% at 5 km to ±8% at the marathon, plus the CS fit's own error. When the two routes disagree, it's at least half the gap between them.

### Fitness, fatigue and form ahead (`forecast.ts`)

The same 42 and 7-day model as the Performance chart, run forward on the planned sessions' TSS, with rest on unplanned days, to the A race (or 6 weeks).
Race-day form of +5 to +25 is the TrainingPeaks rule of thumb, a coaches' convention rather than a research finding.

### Recovery trends

A straight line through the 7-day mean of HRV and resting HR over 28 days, projected 14 days with an 80% band. The page says when the line would leave your normal range, and when the trend is weak (R² under 0.3).

### Personal risk model (`risk.ts`)

- **Labels:** a "bad day" is sickness or pain logged, or a workout rated weak or very weak (feel 1 or 2).
- **Question:** each day's HRV (in SDs from normal), resting HR change, sleep, load ratio, form and stress predict whether a bad day follows within 2 days.
- **Method:** L2-regularised logistic regression on standardised signals, refitted on each load.
- **Learning:** it needs 60 days with full data and 8 bad days. Until then the fixed thresholds stay.
- **Once ready:** a day it rates at 2 times the usual risk (and at least 30%) counts as a signal in the Insights risk check. The odds per SD show which of your signals matter most for you.
- **On Dec 12, 2026:** 139 usable days, 0 bad days logged.

### Threshold calibration (`lactate.ts`)

- **Method:** ln(lactate) fitted on speed. LT1 and LT2 are read at 2 and 4 mmol (Heck et al., 1985), and your critical speed divided by that LT2 gives your own ratio, in place of the 1.07 default.
- **Needs:** 5 readings with pace, at 3 or more speeds, some under 2.5 and some over 3.5 mmol.
