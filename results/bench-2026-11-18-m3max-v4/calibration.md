# Calibration (E2/E3 preview) — m3max-v4

Chrome 157.0.8103.79 · Apple M3 Max · darwin 25.6.0 arm64 · git dfb87e9c · run valid: **true**

Preset S1. Kernels timed on the states at step 200 and 1600; summary, copies and draws on the step-1600 state. 5 rounds, rotated order. Medians in ms. performance.now() resolution 0.1 ms (not cross-origin isolated): each kernel sample runs 2–40 steps (aiming at about 250 ms), summary and copy samples repeat until 100 ms have passed, draws are timed one by one.

## Kernel ladder (E2): ms/step, early → late, drift

| N | K0 | K0_noPow | K1 | K0 drift | K0_noPow drift | K1 drift | K1 speedup (early/late) |
|---|---|---|---|---|---|---|---|
| 512 | 3.78 → 5.49 | 5.70 → 5.69 | 1.36 → 1.30 | 45.5% | -0.2% | -5.1% | 2.77× / 4.24× |
| 768 | 7.76 → 10.49 | 12.77 → 12.84 | 3.14 → 3.01 | 35.2% | 0.5% | -4.1% | 2.47× / 3.49× |
| 1024 | 13.09 → 16.34 | 22.43 → 22.47 | 5.41 → 5.43 | 24.8% | 0.2% | 0.3% | 2.42× / 3.01× |
| 1120 | 15.11 → 18.45 | 26.49 → 26.51 | 6.36 → 6.25 | 22.1% | 0.1% | -1.7% | 2.38× / 2.95× |
| 1216 | 18.21 → 21.30 | 31.41 → 31.31 | 7.75 → 7.43 | 17.0% | -0.3% | -4.1% | 2.35× / 2.87× |
| 1248 | 18.53 → 22.15 | 32.79 → 32.94 | 7.89 → 7.78 | 19.6% | 0.5% | -1.3% | 2.35× / 2.85× |
| 1280 | 19.42 → 23.22 | 34.44 → 34.60 | 8.34 → 8.24 | 19.6% | 0.5% | -1.2% | 2.33× / 2.82× |
| 2048 | 48.10 → 53.40 | 88.23 → 88.97 | 21.33 → 21.35 | 11.0% | 0.8% | 0.1% | 2.26× / 2.50× |

## Summary and copy costs: ms

| N | s (summary) | p (pooled A,Q copy) | draft 4-field slice copy |
|---|---|---|---|
| 512 | 0.236 | 0.027 | 0.338 |
| 768 | 0.531 | 0.061 | 0.674 |
| 1024 | 0.928 | 0.112 | 1.151 |
| 1120 | 1.097 | 0.128 | 1.271 |
| 1216 | 1.287 | 0.159 | 1.598 |
| 1248 | 1.351 | 0.165 | 1.603 |
| 1280 | 1.427 | 0.173 | 1.624 |
| 2048 | 3.650 | 0.506 | 4.084 |

## Renderer ladder (E3): ms/draw, median (p95)

| N | R0 main | R0_cached main | R1_1024 main | R1_4096 main | R0_cached worker | R1_1024 worker | R1_4096 worker | R1 worker round trip |
|---|---|---|---|---|---|---|---|---|
| 512 | 6.60 (8.00) | 6.30 (7.30) | 2.20 (2.60) | 2.50 (2.80) | 6.90 | 2.60 | 2.70 | 2.80 |
| 768 | 11.50 (11.90) | 11.30 (11.60) | 4.10 (4.30) | 4.00 (4.30) | 11.90 | 4.10 | 4.10 | 4.20 |
| 1024 | 16.30 (16.60) | 15.90 (16.10) | 6.30 (6.50) | 6.10 (6.30) | 17.30 | 6.70 | 6.40 | 6.50 |
| 1120 | 18.50 (19.30) | 18.00 (18.70) | 7.50 (7.80) | 7.20 (7.50) | 19.65 | 6.90 | 6.70 | 6.80 |
| 1216 | 20.75 (22.00) | 20.30 (20.40) | 8.50 (9.00) | 8.30 (8.70) | 22.40 | 9.30 | 9.00 | 9.00 |
| 1248 | 21.70 (22.80) | 21.20 (22.20) | 8.90 (9.20) | 8.70 (9.10) | 23.30 | 8.40 | 8.20 | 8.30 |
| 1280 | 22.35 (22.60) | 21.80 (22.10) | 9.30 (9.40) | 9.00 (9.10) | 24.30 | 10.30 | 9.90 | 10.00 |
| 2048 | 47.70 (48.80) | 46.50 (46.70) | 21.70 (21.90) | 21.30 (21.70) | 51.20 | 22.90 | 22.25 | 22.30 |

LUT exact-bin fraction: 1024 bins: AHL 22.0%, biomass 26.7%; 4096 bins: AHL 5.7%, biomass 6.5%. Model uses **R1_4096**.

## Linear fits (value = a + b·N²)

| term | a (ms) | b (ms per megacell) | R² | max rel. residual |
|---|---|---|---|---|
| c | 0.016 | 5.078 | 0.9999 | 2.0% |
| s | 0.011 | 0.867 | 1.0000 | 1.7% |
| p | -0.018 | 0.123 | 0.9965 | 47.4% |
| rMain | 1.181 | 4.795 | 0.9999 | 2.5% |
| rWorker | 1.104 | 5.025 | 0.9934 | 10.6% |

## Predicted thread demand at 120 SPS / 60 draws/s (b=2, k=1), % of one thread

| N | Main-Direct main | W-Transfer worker | W-Transfer main | W-Offscreen worker |
|---|---|---|---|---|
| 512 (measured terms) | 32% | 18% | 15% | 34% |
| 768 (measured terms) | 64% | 40% | 24% | 65% |
| 1024 (measured terms) | 107% | 71% | 37% | 109% |
| 1120 (measured terms) | 125% | 83% | 43% | 122% |
| 1216 (measured terms) | 149% | 100% | 50% | 153% |
| 1248 (measured terms) | 154% | 103% | 52% | 151% |
| 1280 (measured terms) | 162% | 109% | 54% | 167% |
| 2048 (measured terms) | 406% | 281% | 128% | 411% |

Fitted crossovers (first multiple of 16 at ≥ 100%): Main-Direct 992, W-Offscreen worker 992, W-Transfer worker 1232.

**N_mid (provisional): 1088** via primary (feasible band 1056–1152): Main-Direct 120%, W-Transfer worker 79%, W-Offscreen worker 121%; D_main/D_worker ratio 1.509 (primary rule needs ≥ 1.222).

## Draw phase split: ms, median (setup / pixel fill / putImageData)

| N | R0 main | R0_cached main | R1_4096 main | R1_4096 worker (fill / put) | put share of R1_4096 main |
|---|---|---|---|---|---|
| 512 | 0.00 / 6.50 / 0.00 | 0.00 / 6.30 / 0.00 | 0.00 / 2.45 / 0.00 | 2.60 / 0.00 | 0% |
| 768 | 0.00 / 11.40 / 0.10 | 0.00 / 11.30 / 0.00 | 0.00 / 4.00 / 0.05 | 4.10 / 0.10 | 1% |
| 1024 | 0.00 / 16.20 / 0.10 | 0.00 / 15.90 / 0.10 | 0.00 / 6.00 / 0.10 | 6.30 / 0.10 | 2% |
| 1120 | 0.00 / 18.30 / 0.10 | 0.00 / 17.90 / 0.10 | 0.00 / 7.10 / 0.10 | 6.60 / 0.10 | 1% |
| 1216 | 0.00 / 20.60 / 0.10 | 0.00 / 20.20 / 0.10 | 0.00 / 8.20 / 0.10 | 8.90 / 0.10 | 1% |
| 1248 | 0.00 / 21.50 / 0.10 | 0.00 / 21.10 / 0.10 | 0.00 / 8.60 / 0.10 | 8.10 / 0.10 | 1% |
| 1280 | 0.00 / 22.20 / 0.10 | 0.00 / 21.70 / 0.10 | 0.00 / 8.90 / 0.10 | 9.80 / 0.10 | 1% |
| 2048 | 0.00 / 47.30 / 0.40 | 0.00 / 46.20 / 0.30 | 0.00 / 21.00 / 0.30 | 22.00 / 0.30 | 1% |

## `x ** n` value-class probe (n = 4): ns per element

| loop | zeros | positive | tiny | subnormalF32 |
|---|---|---|---|---|
| pow | 3.36 | 8.14 | 8.12 | 8.17 |
| mul | 0.77 | 0.76 | 0.76 | 0.76 |
| powAfterMax | 3.44 | 8.63 | 3.47 | 3.51 |
| mulAfterMax | 1.46 | 0.76 | 0.76 | 0.76 |

## Proposed E4 grid set (fitted model), % of one thread

| N | Main-Direct main | W-Transfer worker | W-Transfer main | W-Offscreen worker |
|---|---|---|---|---|
| 768 | 63% | 40% | 24% | 64% |
| 1024 | 107% | 70% | 37% | 108% |
| 1088 | 120% | 79% | 41% | 121% |
| 2048 | 405% | 281% | 128% | 411% |
