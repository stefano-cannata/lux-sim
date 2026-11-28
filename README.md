# Lux-Sim

Lux-Sim is an interactive browser simulator of bacterial quorum sensing and quorum quenching. A reaction–diffusion model on an N × N grid runs, draws and takes brush input while it plays. It was built for the bachelor's thesis *Main Thread or Worker? A Cost Model and Measurements for an Interactive Reaction–Diffusion Simulator in the Browser* (Computer Science, Department of Information Engineering and Computer Science, University of Trento).

The thesis compares three ways of placing simulation and drawing in a web page:

- **Main-Direct:** everything runs on the main thread;
- **W-Transfer:** a Web Worker simulates and transfers snapshots, and the main thread draws them;
- **W-Offscreen:** a Worker simulates and draws into an `OffscreenCanvas`.

It predicts their throughput with a cost model calibrated in the browser, and measures playback (E4) and brush painting (E6) in Chrome. This repository holds the simulator, the three architectures, the benchmark pages and scripts, the recorded results, and the scripts that turn the results into the thesis tables and figures.

The model is a qualitative demonstration, not a validated biological model ([docs/MODEL.md](docs/MODEL.md)).

## Run the simulator

Use Node.js `^20.19.0` or `>=22.12.0`. The app runs entirely in the browser, with no backend.

```bash
npm ci
npm run dev        # http://localhost:5173/
```

```bash
npm test           # unit, parity and app tests (Vitest, jsdom)
npm run check      # TypeScript
npm run build      # type check and production build
```

## Reproduce the thesis results

### From the recorded data

The data the thesis uses are in `results/bench-2026-11-18-m3max-v4/`. The two analysis steps rewrite the derived files in that folder; on the recorded data they reproduce them exactly, so `git status` stays clean:

```bash
node scripts/bench/fit-cost-model.mjs results/bench-2026-11-18-m3max-v4/micro.json
node scripts/bench/analyze-arch.mjs results/bench-2026-11-18-m3max-v4 --calibration=results/bench-2026-11-18-m3max-v4/calibration.json
```

`fit-cost-model.mjs` writes `calibration.json` and `calibration.md`; `analyze-arch.mjs` writes `arch-summary.json`, `arch-summary.md` and `figure-data.json`. The tables and figures are drawn from these files:

```bash
python3 -m venv .venv
.venv/bin/pip install -r scripts/figures/requirements.txt
.venv/bin/python scripts/figures/make_tables.py    # Tables 1-4 -> manuscript/tables/
.venv/bin/python scripts/figures/make_figures.py   # Figures 1-6 -> manuscript/figures/
```

Fig. 1 is a screenshot of the app; its frames and readouts are in `results/app-capture-2026-11-18/`. To retake it, start the dev server (`npx vite`) and run `node scripts/figures/capture-app.mjs`.

### New measurements

The runner builds the app, serves it with `vite preview` and drives a visible window of stock Google Chrome through Playwright, so Chrome must be installed. Keep the window visible and in the foreground: the runner marks a run invalid if the window loses visibility or focus. With `$OUT` a new results directory, the thesis measurements are

```bash
node scripts/bench/run.mjs micro --sizes=512,768,1024,1120,1216,1248,1280,2048 --out=$OUT
node scripts/bench/fit-cost-model.mjs $OUT/micro.json
node scripts/bench/run.mjs e4 --out=$OUT --no-build   # likewise e6 and coalesce
node scripts/bench/analyze-arch.mjs $OUT --calibration=$OUT/calibration.json
```

The defaults are the thesis settings: E4 and E6 run grids of 768², 1024², 1120² and 2048² with all three architectures, five repetitions each, for 20 s (E4) or 10 s (E6); the pointer-dispatch probe (`coalesce`) runs each mode twice. The thesis data come from an Apple M3 Max laptop with a 120 Hz display, macOS 26.6 and Chrome 157; absolute numbers depend on the machine.

## What is where

| Path | Contents |
| --- | --- |
| `src/simulation/` | the model: state, kernels (K0 reference, K1 optimised), presets |
| `src/arch/` | the three architectures, their shared core and pacing policy, the recording page, the parity test |
| `src/bench/` | the calibration microbenchmark, the input-clock check and the pointer-dispatch probe |
| `src/main.ts`, `src/ui/`, `src/app/` | the interactive simulator; `src/ui/renderers.ts` holds the optimised renderer R1 |
| `scripts/bench/` | the runner, the experiment drivers, the cost-model fit and the analysis |
| `scripts/figures/` | the thesis tables and figures, and the Fig. 1 capture |
| `results/` | the recorded data the thesis uses |
| `docs/` | the [code map](docs/ARCHITECTURE.md) and the [implemented model](docs/MODEL.md) |

## Provenance

The data were recorded before this repository was published, from a revision of the private development repository; the `git` fields in the result metadata name that revision. The engine (`src/simulation/`), the architectures and recording page (`src/arch/`), the benchmark pages (`src/bench/`) and the runner (`scripts/bench/run.mjs`, `scripts/bench/arch-runs.mjs`) are byte-identical to it. Later changes concern the interactive app, the analysis and figure scripts, the documentation and the package metadata. Some code comments cite "blueprint v4": that is the internal design document, whose design the thesis describes.

## License

MIT, see [LICENSE](LICENSE).
