# Implemented model

Status: checked 18 November 2026. This document describes the code, not a validated reproduction of a published biological model. The effective A/Q model is inspired by, but not a demonstrated reduction of, the QS/QQ models of [Cimolato et al. (2025)](https://doi.org/10.1109/TMBMC.2025.3554671).

## State and assumptions

A square grid stores each field in a flat `Float32Array`, indexed by `y * size + x`. A grid cell represents a local patch, not an individual bacterium.

| Field | Interpretation | Update |
| --- | --- | --- |
| A | Extracellular AHL signal | Diffusion, production, and removal |
| Q | Normalized local activation in [0, 1] | Relaxation toward a Hill response |
| B | Local biomass density | Fixed unless painted or optional growth is enabled |
| E | Local quenching intensity | Fixed unless painted or a preset is applied |

Scratch arrays hold the next A, Q, and B values. There is no intracellular AHL field, explicit receptor field, individual-agent state, or synthase I field in the current model.

## Equations and actual update order

The model terms implemented in [engine.ts](../src/simulation/engine.ts), [ode.ts](../src/simulation/ode.ts), and [growth.ts](../src/simulation/growth.ts) are listed below. The app and the measured architectures run the optimized kernel K1 ([kernels.ts](../src/simulation/kernels.ts)), which computes the same terms; it differs from `stepEngine` only in evaluating the Hill power `A^n` by repeated multiplication instead of `**` (see [ARCHITECTURE.md](ARCHITECTURE.md)):

```text
dA/dt = D * Laplacian(A) + B * (alpha0 + alpha1 * Q) - (delta + 4 * E) * A
dQ/dt = (H(A) - Q) / tau
H(A)  = A^n / (A^n + theta^n)

When growth is enabled:
dB/dt = mu * B * (1 - B / K) + DB * Laplacian(B)
```

The multiplier **4** on E is present in the code; older specifications omitted it. E is an effective intensity rather than a documented enzyme concentration.

The discrete Laplacian uses north, south, east, west, and center values, divided by `dx²`. At the edges, coordinates are clamped to the nearest grid cell, implementing the no-flux boundary convention used by the app.

Each numerical step proceeds as follows:

1. Compute A-next from old A, Q, B, and E; clamp it to be nonnegative.
2. Compute Q-next from the **new, unrounded JavaScript Number A-next** and old Q; clamp it to [0, 1]. The engine does not read back the rounded Float32 scratchA value for this calculation.
3. Copy the scratch A/Q arrays into the live arrays after processing the grid.
4. If growth is enabled, compute B-next from old B with logistic growth and diffusion, clamp it to be nonnegative, then copy it back.
5. Advance model time by `dt`.

This is an explicit sequential update. Calling it simultaneous forward Euler for the entire coupled system would omit the fact that Q uses the newly computed A. That ordering must be reproduced in parity checks and described when comparing against a reference solver.

Q is updated even where B is zero. Production is multiplied by B, and the active-fraction metric excludes cells below the occupancy cutoff. The interpretation of Q in empty space deserves review if growth or painting becomes part of a scientific experiment.

## Defaults

Source: [params.ts](../src/simulation/params.ts).

| Parameter | Default | Meaning |
| --- | ---: | --- |
| D | 0.9 | Signal diffusion |
| delta | 0.015 | Natural signal removal |
| alpha0 | 0.0045 | Basal signal production per biomass density |
| alpha1 | 0.11 | Activation-dependent production gain |
| theta | 0.34 | Hill midpoint |
| n | 4 | Hill exponent |
| tau | 8 | Activation response timescale |
| dt | 0.1 | Model time per numerical step |
| dx | 1 | Grid spacing in model units |
| quorumFraction | 0.02 | Global active-fraction threshold for the quorum readout |
| growthEnabled | false | Whether B evolves |
| mu | 0.05 | Logistic growth rate |
| K | 1 | Carrying capacity |
| DB | 0.01 | Biomass diffusion |
| BPaint / EPaint | 1 / 0.2 | Values written by the brushes |

The alpha0 slider uses 0.0005 increments and four decimal places so it can represent the unchanged default 0.0045 exactly.

These are tuned demonstration values, not established literature-derived parameters. Clamping is not evidence of numerical accuracy or stability. The matched execution owner checks finite values and basic parameter domains, but the numerical kernel has no stability guard or timestep-convergence study. Review the combined diffusion, reaction, and growth updates before making numerical accuracy claims.

## What the readouts mean

- A patch is occupied when `B > 1e-6` and active when `Q >= 0.5`.
- `biomassActiveFraction` counts active occupied patches divided by all occupied patches. It is **not weighted by biomass density** and is zero for an empty grid.
- `meanA` averages A over the entire grid, including empty space. `summarizeGrid` returns it, but the current chart shows only the active fraction.
- Time to quorum is the first **observed** model time at which the active fraction reaches `quorumFraction`. During playback, observation happens at the end of each requested step batch, independently of chart throttling. Reset, manual stepping, painting, and threshold edits also observe the current state.
- Changing the quorum threshold clears the old crossing and immediately observes the current state under the new threshold. If already above it, the current absolute model time is recorded; earlier crossings are not reconstructed. Reapplying the same threshold retains the existing crossing. Reset clears history. Painting retains a crossing for the current threshold, even if occupancy changes later bring the fraction below it.

With growth, tiny diffusion tails can count as occupied even when they are invisible in the renderer. This can change the denominator of the active fraction. A metric definition suitable for experiments must be chosen explicitly.

## Units and geometry

The numerical parameters use model units. The current working tree displays time in `tu`; each step advances 0.1 tu by default. Wall-clock seconds and model time are separate.

The UI reports field dimensions in grid cells and grid spacing in model units (`dx = 1` by default). [units.ts](../src/simulation/units.ts) formats model time only. Unsupported conversions to seconds and millimeters have been removed; the display makes no biological calibration claim.

Preset coordinates and radii are fractions of grid width, while `dx` stays fixed. Increasing grid size therefore increases the domain and colony sizes in model units. It is **not mesh refinement of a fixed physical scene**.

## Presets

| Preset | Geometry and intended demonstration |
| --- | --- |
| S1 | One dense central colony |
| S2 | S1 with a central quenching disk |
| S3 | Two colonies with an intervening quenching rectangle |
| S4 | Close small-colony pair, tuned to activate at the default grid size |
| S5 | Far small-colony pair, tuned to remain OFF over the tested window at the default grid size |
| S6 | Small central seed; growth must be enabled separately |

Default grid size is 128; supported sizes are 64, 128, 256, 512, and 1024. Presets reset geometry and A/Q but do not reset parameters. Outcomes depend on size, parameters, and observation duration.

Growth-off leaves B unchanged by the engine. Growth-on can alter every preset: B=K makes the local logistic term zero initially, but diffusion at colony edges still changes B. Older notes incorrectly described dense colonies as unchanged with growth enabled.
