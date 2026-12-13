# Sprint 13: coach v2 and the feedback loop

Status: built Dec 13, 2026 on branch `sprint-13-coach`, on top of Sprint 12. Migration 0012 applied.

## Goal

A coach that knows you, acts on the calendar through the compiler, speaks first when it notices something, and earns trust with a visible track record, at zero cost.

**Gaps closed:** built-in AI; reality check; coach reaches out; data in silos.

## What you'll notice

- **"I'm in London Mon–Wed, no gym"** in the coach chat gives one card with the rebuilt week, made by the plan compiler and checked by the rules. Accept saves the block and the changes; removing the block in the Calendar undoes them.
- **"Remember this?"** When you tell the coach something lasting ("I can't train on Tuesday evenings"), it offers a card. Bloomie also spots patterns in your training each night and asks on Today first. A confirmed "avoid" fact rebuilds the next 4 weeks to keep that time free, and later plans respect it.
- **Settings → What Bloomie knows:** every fact, where it came from and why. Confirm, edit, delete (deleted facts are never suggested again) or add your own. Only confirmed facts reach the coach and the plan.
- **A coach note on Today** when something is new, at most one a day: easy runs drifting above LT1, a level that moved, a pattern it noticed, or the day's Insights line. On Sundays, a weekly note: sessions done, running hours, levels, what it learned, next week's key sessions.
- **Coach → Track record:** each night's 14-day forecasts (HRV 7-day mean, fitness if the plan is done) scored against what happened, with the share inside the band. Also accepted coach proposals, and whether you kept to them.
- **The coach is faster and cheaper per question.** It starts from today's snapshot and your confirmed facts, so most answers need one tool call or none. Every tool result is capped at 2,000 characters, with the rest a `get_more` call away.
- **Free-model budgets:** Gemini first, then Cloudflare Workers AI (if you add its keys), then Groq for short prompts only. Each has a daily request budget shown in Settings → System. When all are used up, the chat says so plainly.
- **Reality check:** the coach is told to disagree, with the number, when a goal, a volume jump, racing tired or training ill doesn't add up.
- **MCP:** a read-only server at `/api/mcp` with get_state, get_activities, get_plan and get_insights, for Claude Desktop or any MCP client. Make a token in Settings → System; it's shown once with the config to paste.

## How it works

| Part | Where |
| --- | --- |
| Context | `src/lib/coach/context.ts`: readiness and its parts, load, today and tomorrow, zones and the rolling estimate, next race, top gaps, levels, blocks ahead, confirmed facts. Capped at 6,000 characters (about 1,500 tokens). |
| Caps and budgets | `src/engine/coach/budget.ts`: results over 2,000 characters are cut and kept for `get_more` within the reply. A provider is skipped once its daily requests are used. Defaults: Gemini 200, Cloudflare 80, Groq 400; set them with `GEMINI_DAILY_REQUESTS` and the like. Groq is also skipped for prompts over about 4,000 tokens. Usage is in `provider_usage`. |
| New tools | `propose_week_change` (block → `previewBlock` → compiler dry run → one card; accepting runs `addBlockAndCompile`, one plan change). `remember_fact` (a card; accepting stores it confirmed). `get_more` (pages of a cut result). |
| Memory | `src/engine/coach/memory.ts`, run nightly over 8 weeks. A weekday or its evening with 3+ skipped or missed sessions, at least half of that day's, becomes an "avoid" suggestion. A session type skipped over 60% of the time is noted. Average RPE of 5+ on easy runs, or 8+ on threshold, with 4+ ratings, is noted. HRV 8%+ down the morning after runs of 75+ min, over 4+ runs, is noted. Each fact has a stable key, so it's suggested once. |
| Avoid in the plan | `compile(…, avoid)`: an evening session on that weekday moves to the morning if it's alone that day; otherwise the session moves to an empty day of the same week that passes the rules. If there's none, it stays and the reason says why. |
| Notes | `src/engine/coach/notes.ts` and `src/lib/data/notes.ts`. Candidates are scored and the top one not shown in the last 7 days is kept. Notes are template-written, so they cost nothing and can't invent a number. |
| Track record | `src/lib/data/record.ts`. HRV: the trend line's 14-day projection with its 80% band. Fitness: the plan's TSS run forward, with a band of ± half the expected change (at least ±2). Scored on the day. A proposal is "kept to" when every session it touched that is now past was done. |
| MCP | `src/lib/mcp.ts` and `src/app/api/mcp/route.ts`: JSON-RPC over HTTP POST (no streaming), protocol 2025-06-18, tools marked read-only. The token is accepted as `Authorization: Bearer` or `?token=`. Only its SHA-256 is stored, compared in constant time. |
| Nightly job | After the snapshot: memory, forecasts, scores, the weekly note (Sundays), then the coach note. The sync's time limit goes from 60 to 300 s for the extra steps. |
| Evals | `npm run eval:coach` (Mac, `.env.local`): 30 questions on your real data, checking the tools used, the words in the answer and the card made, 7 s apart. Ship at 25/30. |

## Data (migration 0012)

`memory_facts` (key, kind, text, source, evidence, data, confirmed, dismissed); `forecasts` (kind, made on, target date, predicted, band, actual, hit); `coach_notes` (date, daily or weekly, key, text, link, dismissed); `provider_usage` (day, provider, requests, tokens). The MCP token's hash is in `settings` as `mcp.token_hash`.

## What the data showed

- **Tomorrow's first note will be about easy runs:** Dec 8 and Dec 12 averaged 170 and 164 bpm against an easy ceiling of 160 (88% of LTHR 182, since LT1 HR isn't set). Dec 5 was 169 bpm, so it says "again". This is the open chest-strap question in another form.
- **No "avoid" facts yet:** the plan only started on Dec 13, so there's no history of skipped sessions to learn from.
- **No RPE logged yet,** so there's no calibration.
- **No runs of 75 min or more in the last 8 weeks,** so the HRV response can't be measured.

## Differences from the backlog

- **Notes come from templates, not Gemini Nano.** They cost nothing, run in the nightly job, and can't invent numbers.
- **Cloudflare Workers AI is in the chain but off until you add `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_AI_TOKEN`.** It's optional; Gemini and Groq work without it.
- **Experiment results aren't learned as facts yet:** experiments store no result row (they're worked out on the Insights page). They can come once results are stored.
- **The MCP server doesn't stream and uses a personal token, not OAuth.** Claude Desktop connects through `mcp-remote` with the token header. Apps that only take a URL use `?token=`.
- **The evals haven't been run.** They need your keys and network access, so the 25/30 bar is checked on your Mac (open items).

## Done when

- [ ] 20 questions in a row are answered at no cost, with no 413 or limit errors. (Results are capped at 2,000 characters; the budgets make limits visible.)
- [ ] Declining Tuesday-evening sessions three times gives a "Remember this?" card, and after you confirm, the plan avoids Tuesday evenings. (Engine tests pass.)
- [ ] The London example ends with an accepted, rule-checked week in the calendar.
- [ ] Claude Desktop can read today's plan through MCP.
- [ ] `npm run eval:coach` passes 25 of 30.

## Tests

175 pass (11 new):
- memory extraction from made-up weeks (Tuesday evenings declined 3 of 4)
- the plan respecting avoid days
- result caps and paging
- budgets and the Groq prompt limit
- the notes
- forecast scoring
- the MCP protocol and tokens

The compiler property test now includes random avoid days. 3 replay tests skip without the fixture.
