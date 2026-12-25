# Insights: targets and sources

Every gap check in `src/engine/insights/checks.ts` compares one of your numbers with a target from this page.
The app cites the same sources in one line on each card (`src/engine/insights/sources.ts`).
Targets are starting values. Sprint 7 replaces the fixed ones with thresholds learned from your own data.

A check needs enough data to say anything. When it does not have it, the area shows "not enough data" rather than a guess.

## Severity

| Level | Meaning | Shown |
| --- | --- | --- |
| 3, urgent | Act today or this week | On Today the same day |
| 2, gap | Clearly off target for 2+ weeks | Insights page, weekly review |
| 1, watch | Slightly off, or a weak signal | Insights page, lower down |

## Severity per check (as coded)

| Check | Watch (1) | Gap (2) | Urgent (3) |
| --- | --- | --- | --- |
| Sleep duration, 21-night mean | | under 7 h | under 6 h |
| Sleep regularity, mid-sleep SD or weekend shift | over 60 min | over 90 min | |
| HRV | | 3 of 7 nights under the band, or 7-day mean under it | both, with 5 nights under |
| Resting HR, 7-day mean on baseline | +3 bpm | +5 bpm | |
| Easy share of run time, 28 days | easy-run HR over LT1 + 3 | under 70% easy | |
| Load spike (ratio over 1.5, CTL +7 in 7 days, running +30%) | | any one | two or more, or ratio over 2 |
| Monotony, 7 days | | over 2.0 | |
| Runs a week, 4 weeks | under 3 | under 2 | |
| Longest run, 8 weeks | under 60 min | under 45 min | |
| Strength a week, 4 weeks | under 2 | under 1 | |
| Threshold speed, about 12 weeks | under +1% and HR at 12 km/h not 2 bpm lower | down more than 2% | |
| Garmin stress, 14 days on baseline | +5, or 30 min less sleep after heavy work days | +10 | |
| Risk signals at once | | 2 | 3 or more |
| Wellness logs, 14 days | under 4 | | |

Cards are ordered by severity × 10, plus 1 point per week the gap has lasted (up to 6), plus an area weight (risk +6, recovery +3, sleep and load +2, inputs −4), plus 2 when it is new today, minus 3 for each "Not now" in the last 60 days.
"Not now" hides a card for 7 days and "Not relevant" for 90, unless it gets more severe.

## Sleep

**Duration.** Mean of the last 21 nights (at least 10 with data).
Target 7 h or more for adults (Watson et al., 2015), and athletes often need more (Walsh et al., 2021).
Under 7 h is a gap, under 6 h urgent.
Under 6 h a night was linked to about 4 times the odds of catching a cold after exposure (Prather et al., 2015).
The card also shows your own HRV after nights of 7 h or more against shorter nights, over 90 days, when each group has 8 nights.
The suggested bedtime is your median wake time minus 7 h 45 min in bed.

**Regularity.** Mid-sleep time (halfway between falling asleep and waking), last 21 nights.
A watch when its spread (SD) is over 60 min, or when mid-sleep on Saturday and Sunday is over 60 min later than on weekdays ("social jet lag", Roenneberg et al., 2012). Over 90 min is a gap.
Sleep regularity predicted mortality more strongly than sleep duration in 60,000 UK Biobank adults (Windred et al., 2024).

## Recovery

**HRV.** Nightly HRV against your own 60-day normal band (mean ± 1 SD), as on Today.
A gap when 3 or more of the last 7 nights fall below the band, or the 7-day mean is below it. Urgent when both hold and 5 nights are below.
The 7-day rolling mean against a personal band is the recommended way to read HRV (Plews et al., 2013), and training guided by it matched or beat fixed plans (Javaloyes et al., 2019).

**Resting HR.** 7-day mean against the mean of the 53 days before it.
Watch at +3 bpm, gap at +5 bpm. A sustained rise in morning HR at rest goes with fatigue or oncoming illness (Buchheit, 2014).

## Intensity distribution

Runs in the last 28 days, at least 3. Time is split with lap HR into easy (under LT1), threshold (LT1 to LTHR) and hard (above), as on the Dashboard.
Well-trained endurance athletes spend about 75 to 80% of sessions or time easy (Seiler, 2010), and the Norwegian model keeps easy days clearly under LT1 and adds controlled threshold work (Casado et al., 2023).
A gap when under 70% of run time is easy; a watch when easy runs average more than 3 bpm over LT1.
The card also shows the median average HR of runs with no lap above LTHR, as a share of LTHR, against your LT1.

## Load

**Spikes.** Acute:chronic ratio (7-day mean daily TSS over 28-day mean) above 1.5, fitness (CTL) up more than 7 in 7 days, or weekly running distance up more than 30% on the mean of the 4 weeks before (when over 10 km).
Big jumps in load over what you are used to go with more injuries (Gabbett, 2016). The ratio itself is disputed as a precise tool (Impellizzeri et al., 2020), so Bloomie uses it as one signal among several.
Novice runners who increased weekly distance by more than 30% got more injuries in some analyses (Nielsen et al., 2014).

**Monotony.** Mean daily TSS over its SD, last 7 days, when the week has some load (100+ TSS). Above 2.0 is a gap (Foster, 1998), because the same load every day with no easy days goes with illness and staleness.

## Consistency

**Frequency.** Runs a week over the last 4 weeks. Under 3 is a watch, under 2 a gap.
World-class distance runners' results were best predicted by their accumulated volume of easy running (Casado et al., 2021), and that volume comes from running most days. Three runs a week is a practical floor for steady progress, not a target.

**Long run.** Longest run in the last 8 weeks. Under 60 min is a watch, under 45 min a gap.

## Strength and mobility

Strength sessions a week over the last 4 weeks. Under 2 a week is a watch, under 1 a gap.
Strength training cut sports injuries by about a third in a meta-analysis (Lauersen et al., 2014), and 2 to 3 sessions a week improve running economy (Blagrove et al., 2018).

## Aerobic fitness

From the rolling threshold estimates (quality "good"), now against about 12 weeks ago.
A watch when LT2 speed improved under 1% and HR at 12 km/h fell under 2 bpm; a gap when LT2 speed fell more than 2%.
A lower HR at a fixed speed is a practical marker of better aerobic fitness (Buchheit, 2014).

## Stress and life load

Garmin's all-day stress score, 14-day mean against the 90 days before. A watch at +5, a gap at +10. Also shows sleep on days logged as heavy work days (work load 4 or 5) against other days, when there are 4 of each.
Life stress raises injury risk in athletes (Ivarsson et al., 2017), and student athletes got more illness and injury in high academic-stress weeks (Hamlin et al., 2019).

## Injury and illness risk

Counts these signals in the last few days:
- acute:chronic load above 1.3
- HRV 7-day mean below the band
- sleep under 6.5 h on average over the last 3 nights
- resting HR 5 bpm or more above baseline today
- soreness 4 or 5, pain or sickness logged in the last 3 days

Three or more at once is urgent ("consider an easy day"), two is a gap. The signals come from the sections above; the point of the check is that they add up.
Adolescent athletes sleeping under 8 h had 1.7 times the injury rate (Milewski et al., 2014).

## Inputs

When fewer than 4 of the last 14 days have a wellness log, the soreness, work-load and sickness parts of the checks above are off. That shows as a "watch" card.

## Outcome checks and experiments

**Outcome checks.** When you answer "Will do" or "Did it", Bloomie keeps the metric's value that day. 14 days later it compares with now and says whether it moved by more than the metric's smallest meaningful change: 0.25 h sleep, 15 min mid-sleep spread, 2 ms HRV, 2 bpm resting HR, 5 points easy share, 0.5 runs a week, 5 min long run, 0.5 strength sessions a week, 1% LT2 speed, 3 stress points, 0.1 load ratio.

**Experiments.** Two weeks of one change against the two weeks before. For each metric: the means, the difference, and the difference over the pooled SD (Cohen's d).
"Clear change" needs |d| ≥ 0.5 and 10 days with data on each side; anything less reads "within day-to-day noise". One n-of-1 test cannot rule out other causes (season, work, illness), so the result says so.

## References

- Blagrove RC, Howatson G, Hayes PR (2018). Effects of strength training on the physiological determinants of middle- and long-distance running performance: a systematic review. *Sports Medicine* 48:1117–1149.
- Buchheit M (2014). Monitoring training status with HR measures: do all roads lead to Rome? *Frontiers in Physiology* 5:73.
- Casado A, Hanley B, Santos-Concejero J, Ruiz-Pérez LM (2021). World-class long-distance running performances are best predicted by volume of easy runs and deliberate practice of short-interval and tempo runs. *J Strength Cond Res* 35:2525–2531.
- Casado A, Foster C, Bakken M, Tjelta LI (2023). Does lactate-guided threshold interval training within a high-volume low-intensity approach represent the "next step" in the evolution of distance running training? *IJERPH* 20:3782.
- Foster C (1998). Monitoring training in athletes with reference to overtraining syndrome. *Med Sci Sports Exerc* 30:1164–1168.
- Gabbett TJ (2016). The training-injury prevention paradox: should athletes be training smarter and harder? *Br J Sports Med* 50:273–280.
- Hamlin MJ, Wilkes D, Elliot CA, Lizamore CA, Kathiravel Y (2019). Monitoring training loads and perceived stress in young elite university athletes. *Frontiers in Physiology* 10:34.
- Impellizzeri FM et al. (2020). Acute:chronic workload ratio: conceptual issues and fundamental pitfalls. *IJSPP* 15:907–913.
- Ivarsson A et al. (2017). Psychosocial factors and sport injuries: meta-analyses for prediction and prevention. *Sports Medicine* 47:353–365.
- Javaloyes A et al. (2019). Training prescription guided by heart-rate variability in cycling. *IJSPP* 14:23–32.
- Lauersen JB, Bertelsen DM, Andersen LB (2014). The effectiveness of exercise interventions to prevent sports injuries: a systematic review and meta-analysis. *Br J Sports Med* 48:871–877.
- Milewski MD et al. (2014). Chronic lack of sleep is associated with increased sports injuries in adolescent athletes. *J Pediatr Orthop* 34:129–133.
- Nielsen RO et al. (2014). Excessive progression in weekly running distance and risk of running-related injuries. *JOSPT* 44:739–747.
- Plews DJ, Laursen PB, Stanley J, Kilding AE, Buchheit M (2013). Training adaptation and heart rate variability in elite endurance athletes. *Sports Medicine* 43:773–781.
- Prather AA et al. (2015). Behaviorally assessed sleep and susceptibility to the common cold. *Sleep* 38:1353–1359.
- Roenneberg T et al. (2012). Social jetlag and obesity. *Current Biology* 22:939–943.
- Seiler S (2010). What is best practice for training intensity and duration distribution in endurance athletes? *IJSPP* 5:276–291.
- Walsh NP et al. (2021). Sleep and the athlete: narrative review and 2021 expert consensus recommendations. *Br J Sports Med* 55:356–368.
- Watson NF et al. (2015). Recommended amount of sleep for a healthy adult: a joint consensus statement of the AASM and SRS. *Sleep* 38:843–844.
- Windred DP et al. (2024). Sleep regularity is a stronger predictor of mortality risk than sleep duration. *Sleep* 47:zsad253.
