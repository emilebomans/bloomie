# Threshold estimation from training data

Bloomie estimates your threshold every day from the runs you already do, with no lab test. The estimate is shown next to your zones and never changes them by itself.

## What it produces

| Output | Meaning | How |
| --- | --- | --- |
| Critical speed (CS) | Highest speed with a metabolic steady state | Fit to your best 3 to 15 min efforts, last 16 weeks |
| LT2 pace | Threshold / MLSS pace | CS ÷ 1.07 |
| LTHR | Heart rate at LT2 pace | HR–speed fit, last 6 weeks |
| LT1 pace and HR | Easy ceiling (moderate–heavy boundary) | CS × 0.806 to 0.842, by CS band |
| HR at 12 km/h | Fitness marker, falls as you get fitter | HR–speed fit |
| VO2max threshold pace | Cross-check only | Garmin VO2max, Daniels–Gilbert, 88% |

## Method

### 1. Per-run effort profile (`src/engine/metrics/efforts.ts`)

From each outdoor run's .FIT records, resampled to 1 Hz:

- **Best efforts**: the furthest distance covered in any window of 1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 30, 40 and 60 min, with its average HR and net grade. Windows never span a pause (gap > 10 s), GPS jumps above 8 m/s are ignored, and windows steeper than ±2% net grade are skipped.
- **Steady segments**: 5-min blocks between minute 10 and minute 70 of a run, flat (±2%), at even pace (speed CV < 6% across 30 s averages), with HR. These feed the HR–speed fit.

Treadmill runs are left out: their speed comes from the watch's own estimate rather than GPS.

### 2. Critical speed (`src/engine/metrics/threshold.ts`)

For the 16 weeks up to each date, take the best effort at 3, 4, 5, 6, 8, 10, 12 and 15 min, and fit the linear distance–time model D = D′ + CS·t.

- Smyth & Muniz-Pumares (2020) did this with 16 weeks of Strava data from more than 25,000 marathon runners, using best efforts over 400 m to 5 km. The distance–time fit was near-linear (R² = 0.999), and the 400/800/5000 m model predicted marathon time best.
- Jones et al. (2019) recommend trial durations from 2–3 min up to 10–15 min, and treat CS as reliable when its standard error is under 5% of CS.
- Lipková et al. (2025) reviewed 19 field-based CS studies. They recommend at least 3 efforts of about 3 to 12 min, and note that training and race data work but cannot prove the efforts were maximal.

The estimate is marked **low** quality when SE > 5% of CS, or when D′ < 50 m or > 450 m. A D′ under 50 m means the window held no hard running, so CS is probably underestimated.

### 3. Threshold (LT2) pace

CS sits on average about 7% above the maximal lactate steady state, with individual studies ranging from 1% to 16% (Jones et al. 2019). Bloomie uses LT2 = CS ÷ 1.07. Norwegian-method threshold work (about 2 to 3.5 mmol/L) sits at or a little below this.

### 4. LT1 (easy ceiling)

A meta-analysis of 26 running studies (527 runners) puts the moderate–heavy boundary at 82.3% of CS on average, with the fraction rising with fitness. Bloomie uses its banded multipliers: 0.806 (CS ≤ 12 km/h), 0.832 (12–14 km/h) and 0.842 (> 14 km/h). This is the pace and HR that easy days should stay under.

### 5. Heart rates

A linear fit of HR on speed over the last 6 weeks of steady segments gives the HR at any pace, which is the idea behind the HR–running-speed index (Vesterinen et al. 2014). Outliers more than 3 robust standard deviations from the line (1.4826 × the median absolute residual) are dropped, so a wrist sensor locking onto cadence on one run cannot skew the fit.

LTHR is the fitted HR at LT2 pace. When recent steady running is more than 10% slower than threshold pace, the value is flagged as extrapolated.

### 6. Cross-check: Garmin VO2max

Garmin's latest VO2max is converted to a pace with the Daniels–Gilbert running-economy equation (VO2 = −4.60 + 0.182258·v + 0.000104·v², v in m/min), with threshold at 88% of VO2max. It is shown for comparison only. Lab studies found watch-derived lactate thresholds off by roughly 12% to 26% in pace (Heiber et al. 2024; Lu et al. 2025), and VO2max estimates carry similar uncertainty.

## Limits

- **Training efforts are not all-out.** CS from training data underestimates true CS unless the window contains hard running (races, threshold or VO2 sessions). The D′ check flags this.
- **GPS noise.** GPS noise and twisty routes add error to short efforts. Track sessions give the cleanest points.
- **Wrist HR.** Wrist HR is unreliable at speed. A chest strap makes the LTHR estimate much better.
- **Group averages.** The CS-to-MLSS (÷1.07) and CS-to-LT1 ratios are group averages, so your personal ratio may differ by a few percent. Lactate readings, logged in Sprint 2, will calibrate them.

## Possible next steps

- **DFA alpha1.** HRV during exercise, with alpha1 ≈ 0.75 for LT1 and 0.5 for LT2, needs beat-to-beat (RR) data from a chest strap with HRV logging on. Rogers et al. (2021) found HR at DFA alpha1 = 0.5 within −4 ± 10 bpm of VT2 heart rate.
- **Per-athlete calibration.** Calibrate the CS ratios against your own lactate readings once there are enough of them.

## Sources

- Smyth B, Muniz-Pumares D (2020). Calculation of critical speed from raw training data in recreational marathon runners. *Med Sci Sports Exerc*. https://pmc.ncbi.nlm.nih.gov/articles/PMC7664951
- Jones AM, Burnley M, Black MI, Poole DC, Vanhatalo A (2019). The maximal metabolic steady state: redefining the "gold standard". *Physiol Rep*. https://www.ncbi.nlm.nih.gov/pmc/articles/PMC6533178/
- Lipková L et al. (2025). Field-based tests for determining critical speed among runners and its practical application: a systematic review. *Front Sports Act Living*. https://www.ncbi.nlm.nih.gov/pmc/articles/PMC11933073/
- The relationship between the moderate–heavy boundary and critical speed in running (systematic review and meta-analysis, 26 studies). https://uhra.herts.ac.uk/id/eprint/11306/2/The_relationship_between_the_moderate-heavy_boundary_and_critical_speed_in_running_-_No_Author_Details.pdf
- Micheli et al. (2025). Factors influencing the proximity and agreement between critical power and MLSS: systematic review and meta-analyses. *PeerJ*. https://peerj.com/articles/19060
- Vesterinen V et al. (2014). Heart rate–running speed index may be an efficient method of monitoring endurance training adaptation. *J Strength Cond Res*. https://pubmed.ncbi.nlm.nih.gov/24345970/
- Rogers B et al. (2021). Detection of the anaerobic threshold in endurance sports: validation of a new method using correlation properties of heart rate variability. *J Funct Morphol Kinesiol*. https://pmc.ncbi.nlm.nih.gov/articles/PMC8167649
- Heiber M et al. (2024). Garmin Fénix 7 underestimates performance at the lactate threshold in comparison to standardized blood lactate field test. *Open Access J Sports Med*. https://pmc.ncbi.nlm.nih.gov/articles/PMC11090120/
- Lu C et al. (2025). Smartwatch estimation of lactate threshold heart rate and pace vs lab testing in 100 recreational runners. *Front Physiol*. https://www.frontiersin.org/articles/10.3389/fphys.2025.1621996/full
