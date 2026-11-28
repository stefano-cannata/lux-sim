# Architecture

Lux-Sim is a client-side TypeScript + Vite app: typed arrays for the simulation state, Canvas 2D for drawing, uPlot for the chart, no backend. One build serves several pages, chosen by URL in `src/main.ts`:

| URL | Page | Code |
| --- | --- | --- |
| `/` | the interactive simulator | `src/main.ts`, `src/ui/`, `src/app/` |
| `/?arch=<kind>&n=<N>` | one measured architecture, playing on its own (manual check) | `src/arch/page.ts` |
| `/?record=<e4\|e6>&arch=<kind>&n=<N>` | recording page for E4 and E6, driven by the runner | `src/arch/record.ts` |
| `/?bench=micro` | calibration microbenchmark (kernel, renderer, summary, copy costs) | `src/bench/micro.ts` |
| `/?bench=input-clock` | check of what `event.timeStamp` measures | `src/bench/input-clock.ts` |
| `/?bench=coalesce&mode=<mode>` | pointer-dispatch probe (the ~8 ms effect) | `src/bench/coalesce.ts` |

`<kind>` is `main-direct`, `w-transfer` or `w-offscreen`.

## Simulation (`src/simulation/`)

- **State:** `GridState` (`types/state.ts`, `grid.ts`) holds the four fields A (AHL signal), Q (activation), B (biomass) and E (quenching) as `Float32Array`s, plus scratch buffers. [MODEL.md](MODEL.md) gives the equations.
- **Kernels** (`kernels.ts`), all with the same signature `(grid, params, steps, simTime) → simTime`:
  - **K0** = `stepEngine` in `engine.ts`, the original kernel. It is the reference oracle.
  - **K0_noPow** = K0 with `A ** n` replaced by repeated multiplication.
  - **K1** = K0_noPow plus hoisting and loop peeling. It is bit-identical to K0_noPow and swaps `grid.A`/`grid.Q` with the scratch buffers each step, so callers re-read them after a call.

  Everything that runs the model, the interactive app and the three architectures, uses **K1**. K0 and K0_noPow stay because the microbenchmark and the kernel tests compare against them.
- **Rest of the model:** `ode.ts` (Hill activation), `diffusion.ts`, `growth.ts` (optional biomass growth), `presets.ts` + `scenarios.ts` (S1–S6 initial states), `params.ts` (defaults and grid sizes), `quorum-tracker.ts` (time to quorum), `units.ts` (model-time formatting).
- `summarizeGrid` in `engine.ts` computes the per-step summary (biomass ON fraction and the rest) shown by the readouts and the chart.

## Rendering (`src/ui/canvas-renderer.ts`, `src/ui/renderers.ts`)

- `canvas-renderer.ts` defines the colour model: absolute or relative colour scale for A, the AHL haze, the biomass ramp, the quorum glow and the quenching boundary. It also holds **R0**, the original per-pixel renderer, which serves as the reference.
- `renderers.ts` holds **R1**: lookup tables plus a reused `ImageData` written through a `Uint32Array`. Its output stays within 1/255 per channel of R0 on simulated frames (tested). `createRenderer('R1')` is what the interactive app and the architectures draw with.

## Interactive app (`src/main.ts`, `src/ui/`, `src/app/`)

- **Markup:** `ui/dom.ts` and `ui/app-markup.ts` build the shell: the top bar (preset, playback, speed, readouts), the canvas, the inspector (Tune, Paint, View, Engine) and the chart.
- **Playback loop:** `app/playback-loop.ts` is driven by `requestAnimationFrame`. A step budget follows the chosen speed tier (`app/speed.ts`: 5–240 steps/s), and catch-up after a stall is limited to 8 steps.
- **Brush:** pressing on the canvas paints a disk of the chosen layer (B or E) and mode (paint or erase). Dragging paints along the path. Every merged pointer position is used, and dabs are interpolated by `strokeCells` in `ui/controls.ts`, so fast drags leave no gaps.
- **Readouts and chart:** `ui/readouts.ts` (model time, biomass ON fraction, time to quorum, runtime metrics); `ui/charts.ts` + `ui/series-buffer.ts` (uPlot chart of the ON fraction).
- **Tests:** they boot the real app in jsdom with a mocked canvas and animation clock (`test/app-harness.ts`, `test/animation-harness.ts`).

## The three measured architectures (`src/arch/`)

All three share one simulation core and one pacing policy. They differ in which thread owns the state, what crosses between threads and how draws are scheduled.

- **`core.ts`:** the simulation core. It builds the start state (preset S1, then 200 K1 steps) on whichever thread owns the state, queues brush edits and applies them at the next chunk boundary (`appliedSeq`), runs a chunk (2 K1 steps + summary) and resets.
- **`policy.ts`:** the common policy:
  - 2 steps per chunk and a cap of 120 steps/s;
  - bounded debt: `nextDue = max(nextDue + period, now)`;
  - display fairness: draw first if a finished chunk is undrawn and at least 1/60 s has passed since the last draw started.
- **`serial-loop.ts`:** chunk and draw as separate MessageChannel tasks on one thread. Main-Direct runs it on the main thread (`main-direct.ts`), W-Offscreen inside its Worker (`w-offscreen.ts`, `offscreen-host.ts`, `offscreen-worker.ts`, drawing to a transferred `OffscreenCanvas`).
- **W-Transfer:** in `w-transfer.ts`, `transfer-host.ts` and `transfer-worker.ts`, the Worker simulates. After each chunk it copies A and Q (and B or E only when they changed) into one of two transferable buffer slots. The main thread draws the newest snapshot on `requestAnimationFrame` and returns the slot.
- **Plumbing:** `env.ts` (clock, task posting, record types: `ChunkRecord`, `DrawRecord`), `types.ts` (the `Architecture` interface and message types), `index.ts` (`createArchitecture(kind, config, canvas)`).
- **Timers:** waits use `setTimeout` callbacks that only post a MessageChannel task, so the browser's 4 ms clamp for nested timers never applies.
- **Timestamps:** all records use epoch milliseconds (`performance.timeOrigin + performance.now()`), so main-thread and Worker records share one time axis.
- **`parity.test.ts`:** checks that, given the same brush edits at the same chunk boundaries, all three architectures hand bit-identical fields to the renderer.

## Benchmarks and scripts

- **`scripts/bench/run.mjs`:** builds, starts `vite preview` and drives headed stock Chrome through Playwright. It runs the calibration (`micro`), `input-clock`, E4, E6 and the pointer-dispatch probe, writing JSON with machine and browser metadata to `results/bench-<date>-<label>/`.
  - `arch-runs.mjs` holds the E4/E6 and probe drivers.
  - `fit-cost-model.mjs` fits the cost model (c, s, p, r_main, r_worker as a + b·N²).
  - `analyze-arch.mjs` writes `arch-summary.md/json` and `figure-data.json`.
- **`scripts/figures/`:** `make_figures.py` draws the thesis figures from `figure-data.json` and the Fig. 1 capture, and `make_tables.py` writes the thesis tables from the result files (Python, pinned in `requirements.txt`, local `.venv`). They write to `manuscript/figures/` and `manuscript/tables/`, creating them if needed. `capture-app.mjs` takes the Fig. 1 screenshot from a running dev server.
- **Results:**
  - `results/bench-2026-11-18-m3max-v4`: the calibration, E4, E6 and the pointer-dispatch probe, recorded in one session, which the thesis uses;
  - `results/app-capture-2026-11-18`: the app frames and readouts behind Fig. 1.

## Commands

```bash
npm run dev      # the app at http://localhost:5173/
npm test         # vitest (jsdom)
npm run check    # TypeScript
npm run build    # type check + production build
```

Measurement, analysis and figure commands are in the [README](../README.md#reproduce-the-thesis-results).
