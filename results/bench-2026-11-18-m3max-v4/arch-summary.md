# Architecture runs — results/bench-2026-11-18-m3max-v4

Cost model: `results/bench-2026-11-18-m3max-v4/calibration.json` (fits a + b·N²). Medians over valid repetitions, [min–max] across repetitions.

## E4 — playback

Chrome 157.0.8103.79, Apple M3 Max, git dfb87e9, started 2026-11-18T11:44:58.601Z; 5 reps, window 20 s.

| N | Architecture | predicted demand | predicted SPS | measured SPS | error | draws/s | chunk ms (pred.) | draw ms (pred.) | main rAF gap p95 / max (ms) | reps |
|---|---|---|---|---|---|---|---|---|---|---|
| 768² | Main-Direct | 63% | 120.0 | 120.1 [120.1–120.1] | +0.1% | 59.4 [59.0–59.5] | 6.60 (6.54) | 3.60 (4.01) | 11.7 / 16.1 | 5 |
| 768² | W-Transfer | 40% | 120.0 | 120.1 [120.0–120.1] | +0.0% | 60.0 [60.0–60.0] | 6.80 (6.60) | 3.70 (4.01) | 9.3 / 9.8 | 5 |
| 768² | W-Offscreen | 64% | 120.0 | 120.0 [120.0–120.1] | +0.0% | 58.8 [58.0–58.9] | 6.60 (6.54) | 3.60 (4.07) | 8.9 / 10.5 | 5 |
| 1024² | Main-Direct | 107% | 112.3 | 114.0 [113.5–114.2] | +1.5% | 56.9 [56.7–57.0] | 11.60 (11.60) | 5.80 (6.21) | 11.9 / 13.9 | 5 |
| 1024² | W-Transfer | 70% | 120.0 | 120.0 [120.0–120.0] | +0.0% | 60.0 [59.9–60.0] | 11.80 (11.71) | 5.90 (6.21) | 9.3 / 14.5 | 5 |
| 1024² | W-Offscreen | 108% | 111.3 | 112.5 [112.3–114.1] | +1.1% | 56.2 [56.1–57.0] | 11.60 (11.60) | 5.90 (6.37) | 9.1 / 16.7 | 5 |
| 1120² | Main-Direct | 126% | 94.9 | 97.0 [95.7–97.1] | +2.2% | 48.4 [47.8–48.5] | 13.70 (13.87) | 6.70 (7.20) | 14.0 / 16.0 | 5 |
| 1120² | W-Transfer | 84% | 120.0 | 120.0 [119.9–120.0] | +0.0% | 59.9 [59.9–60.0] | 14.00 (14.00) | 6.90 (7.20) | 9.2 / 19.3 | 5 |
| 1120² | W-Offscreen | 128% | 94.0 | 96.9 [95.4–97.3] | +3.1% | 48.4 [47.7–48.6] | 13.70 (13.87) | 6.70 (7.41) | 9.2 / 16.7 | 5 |
| 2048² | Main-Direct | 405% | 29.6 | 29.1 [29.1–29.2] | -1.7% | 14.5 [14.5–14.5] | 46.80 (46.27) | 20.20 (21.29) | 47.3 / 49.0 | 5 |
| 2048² | W-Transfer | 281% | 42.8 | 42.1 [41.9–42.2] | -1.5% | 21.0 [20.9–21.0] | 47.40 (46.77) | 20.50 (21.29) | 20.8 / 31.4 | 5 |
| 2048² | W-Offscreen | 411% | 29.2 | 29.6 [29.4–29.6] | +1.2% | 14.7 [14.7–14.7] | 46.60 (46.27) | 20.10 (22.18) | 9.3 / 16.7 | 5 |

W-Transfer/Main-Direct SPS ratio (medians):
- 768²: 1.000× (W-Offscreen/Main-Direct 1.000×)
- 1024²: 1.053× (W-Offscreen/Main-Direct 0.988×)
- 1120²: 1.237× (W-Offscreen/Main-Direct 0.999×)
- 2048²: 1.448× (W-Offscreen/Main-Direct 1.016×)

## E6 — continuous brush stroke

Chrome 157.0.8103.79, Apple M3 Max, git dfb87e9, started 2026-11-18T12:08:29.492Z; 5 reps, window 10 s.

| N | Architecture | SPS | draws/s | chunk / draw ms | dispatched / raw events | UI handler delay p50 / p95 / max (ms) | predicted max main task (ms) | stroke→draw p50 / p95 / max (ms) | v4-original handler delay p50 / p95 / max (ms) | v4-original stroke→draw p50 / p95 (ms) | reps |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 768² | Main-Direct | 120.0 [120.0–120.0] | 58.5 | 6.6 / 3.9 | 601 / 601 | 6.3 / 10.2 / 13.5 | 6.5 | 28.3 / 35.4 / 44.2 | 6.3 / 10.2 / 13.5 | 28.3 / 35.4 | 5 |
| 768² | W-Transfer | 120.0 [120.0–120.0] | 60.0 | 6.8 / 3.9 | 601 / 601 | 2.3 / 4.0 / 4.9 | 4.0 | 31.4 / 33.4 / 34.9 | 2.3 / 4.0 / 4.9 | 31.4 / 33.4 | 5 |
| 768² | W-Offscreen | 120.0 [120.0–120.0] | 57.8 | 6.6 / 4.2 | 601 / 601 | 0.2 / 4.6 / 6.1 | 0.0 | 28.6 / 35.9 / 44.7 | 0.2 / 4.6 / 6.1 | 28.6 / 35.9 | 5 |
| 1024² | Main-Direct | 109.4 [108.4–110.2] | 54.6 | 11.7 / 6.4 | 497 / 601 | 14.0 / 22.6 / 27.8 | 11.6 | 34.0 / 47.4 / 53.6 | 9.0 / 17.3 / 18.3 | 29.5 / 40.5 | 5 |
| 1024² | W-Transfer | 120.0 [120.0–120.0] | 59.9 | 11.9 / 6.5 | 601 / 601 | 5.2 / 8.1 / 13.4 | 6.2 | 37.0 / 39.8 / 44.6 | 5.2 / 8.1 / 13.4 | 37.0 / 39.8 | 5 |
| 1024² | W-Offscreen | 105.2 [105.0–109.4] | 52.5 | 11.8 / 7.1 | 601 / 601 | 0.2 / 5.7 / 10.4 | 0.0 | 30.6 / 40.5 / 46.4 | 0.2 / 5.7 / 10.4 | 30.6 / 40.5 | 5 |
| 1120² | Main-Direct | 92.6 [91.0–93.0] | 46.3 | 13.9 / 7.6 | 404 / 601 | 16.8 / 21.9 / 26.5 | 13.9 | 39.2 / 51.8 / 57.6 | 5.3 / 15.8 / 18.6 | 31.1 / 38.8 | 5 |
| 1120² | W-Transfer | 120.0 [119.8–120.0] | 59.9 | 14.2 / 7.7 | 601 / 601 | 4.3 / 12.2 / 14.5 | 7.2 | 38.8 / 46.3 / 56.2 | 4.3 / 12.2 / 14.5 | 38.8 / 46.3 | 5 |
| 1120² | W-Offscreen | 93.2 [89.2–94.0] | 46.6 | 13.8 / 7.6 | 601 / 601 | 0.2 / 6.4 / 9.6 | 0.0 | 34.7 / 46.0 / 51.1 | 0.2 / 6.4 / 9.6 | 34.7 / 46.0 | 5 |
| 2048² | Main-Direct | 27.2 [27.2–27.8] | 13.6 | 47.0 / 24.7 | 274 / 601 | 30.6 / 46.7 / 47.2 | 46.3 | 124.2 / 148.1 / 157.9 | 8.8 / 16.0 / 47.1 | 95.4 / 118.1 | 5 |
| 2048² | W-Transfer | 41.6 [41.6–41.8] | 20.8 | 47.8 / 23.8 | 501 / 601 | 5.8 / 23.2 / 29.5 | 21.3 | 102.7 / 123.7 / 133.7 | 4.3 / 15.1 / 18.4 | 96.9 / 123.6 | 5 |
| 2048² | W-Offscreen | 28.2 [28.2–28.2] | 14.1 | 46.7 / 23.4 | 601 / 601 | 0.2 / 4.8 / 9.8 | 0.0 | 107.5 / 140.5 / 157.2 | 0.2 / 4.8 / 9.8 | 107.5 / 140.5 | 5 |

Both E6 timings start at the arrival of the **oldest raw event** merged into each dispatched event (from `getCoalescedEvents()`). UI handler delay = handler start − that arrival; stroke→draw = completion of the first draw whose state includes the edit − that arrival, timed on the drawing thread. Under load Chrome merges several raw moves into one dispatched `pointermove`, whose `event.timeStamp` is the newest merged arrival, so the original v4 definition (timed from `event.timeStamp`, last two columns) under-reports the wait the input actually experienced. Cells are medians over reps of the per-run statistic. Censored edits (no later draw in the window): 0.

### Painting vs. the first 10 s of playback

E4 restricted to its first 10 s: the same length as the stroke, from the same start state. Medians over reps.

| N | Architecture | SPS: E4 first 10 s / E6 (change) | chunk ms: E4 first 10 s / E6 | draw ms: E4 first 10 s / E6 (change) |
|---|---|---|---|---|
| 768² | Main-Direct | 120.0 / 120.0 (-0.0%) | 6.70 / 6.60 | 3.4 / 3.9 (+14.7%) |
| 768² | W-Transfer | 120.0 / 120.0 (-0.0%) | 6.90 / 6.80 | 3.5 / 3.9 (+11.4%) |
| 768² | W-Offscreen | 120.0 / 120.0 (-0.0%) | 6.70 / 6.60 | 3.5 / 4.2 (+20.0%) |
| 1024² | Main-Direct | 114.4 / 109.4 (-4.4%) | 11.70 / 11.70 | 5.6 / 6.4 (+14.3%) |
| 1024² | W-Transfer | 120.0 / 120.0 (-0.0%) | 11.80 / 11.90 | 5.7 / 6.5 (+14.0%) |
| 1024² | W-Offscreen | 110.8 / 105.2 (-5.1%) | 11.70 / 11.80 | 6.1 / 7.1 (+16.4%) |
| 1120² | Main-Direct | 97.0 / 92.6 (-4.6%) | 13.80 / 13.90 | 6.5 / 7.6 (+16.9%) |
| 1120² | W-Transfer | 120.0 / 120.0 (-0.0%) | 14.10 / 14.20 | 6.6 / 7.7 (+16.7%) |
| 1120² | W-Offscreen | 97.2 / 93.2 (-4.1%) | 13.80 / 13.80 | 6.5 / 7.6 (+16.9%) |
| 2048² | Main-Direct | 28.4 / 27.2 (-4.2%) | 46.80 / 47.05 | 22.4 / 24.7 (+10.3%) |
| 2048² | W-Transfer | 42.0 / 41.6 (-1.0%) | 47.40 / 47.80 | 20.3 / 23.8 (+17.0%) |
| 2048² | W-Offscreen | 29.4 / 28.2 (-4.1%) | 46.60 / 46.70 | 19.9 / 23.4 (+17.6%) |

## Pointer-dispatch probe

Chrome 157.0.8103.79; display frame interval 8.30 ms (median rAF interval); 2 passes per mode. Scheduled passes: 300 moves with random 20–45 ms gaps (random frame phase) and 30 clicks, sent without waiting for acks. `+awaited` passes: 300 Playwright `mouse.move` calls, each awaited, then a 16 ms sleep (the pattern of the first smoke check). Values are medians across passes.

| main-thread condition | moves dispatched / sent | coalesced per move | move delay p10 / p50 / p90 / max (ms) | click delay p50 / max (ms) | moves right before a rAF callback | median abs(delay − wait to next frame) (ms) |
|---|---|---|---|---|---|---|
| idle | 300 / 300 | 1.00 | 0.5 / 0.8 / 2.1 / 10.0 | 0.6 / 1.3 | — | — |
| idle+awaited | 301 / 300 | 1.00 | 1.7 / 3.9 / 6.2 / 9.2 | 0.4 / 0.4 | — | — |
| raf | 300 / 300 | 1.00 | 1.3 / 4.8 / 7.9 / 9.6 | 0.5 / 0.9 | 100% | 0.55 |
| busy | 172 / 300 | 1.74 | 2.2 / 11.0 / 21.3 / 41.6 | 14.0 / 46.9 | — | — |
| main-direct | 300 / 300 | 1.00 | 0.2 / 2.4 / 7.6 / 11.0 | 0.5 / 2.1 | — | — |
| w-transfer | 300 / 300 | 1.00 | 0.2 / 2.1 / 7.5 / 10.5 | 0.4 / 1.6 | — | — |
| w-transfer+awaited | 301 / 300 | 1.00 | 0.1 / 0.3 / 7.2 / 10.1 | 0.5 / 0.5 | — | — |
| w-offscreen | 300 / 300 | 1.00 | 0.2 / 0.4 / 1.1 / 7.5 | 0.4 / 0.9 | — | — |
| w-offscreen+awaited | 301 / 300 | 1.00 | 0.4 / 5.0 / 7.2 / 8.7 | 0.4 / 0.4 | — | — |
