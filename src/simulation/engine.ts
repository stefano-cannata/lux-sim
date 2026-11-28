import type { GridState, ModelParams } from '../types/state'
import { laplacianAt } from './diffusion'
import { stepGrowth } from './growth'
import { updateQ } from './ode'

export const BIOMASS_OCCUPIED_THRESHOLD = 1e-6
export const QUORUM_ON_THRESHOLD = 0.5
export const QUENCHING_DEGRADATION_SCALE = 4

export type EngineSummary = {
  simTime: number
  meanA: number
  biomassActiveFraction: number
}

export function stepEngine(
  grid: GridState,
  params: ModelParams,
  stepCount: number,
  simTime = 0,
): number {
  const { size, A, Q, B, E, scratchA, scratchQ, scratchB } = grid
  let currentTime = simTime

  for (let step = 0; step < stepCount; step += 1) {
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const index = (y * size) + x
        const a = A[index]
        const q = Q[index]
        const diffusion = params.D * laplacianAt(A, size, x, y, params.dx)
        const production = B[index] * (params.alpha0 + (params.alpha1 * q))
        const decay = (params.delta + (QUENCHING_DEGRADATION_SCALE * E[index])) * a
        const nextSignal = Math.max(0, a + (params.dt * (diffusion + production - decay)))

        scratchA[index] = nextSignal
        // The scheme intentionally advances Q from the newly computed A value.
        scratchQ[index] = updateQ(nextSignal, q, params.dt, params.theta, params.n, params.tau)
      }
    }

    A.set(scratchA)
    Q.set(scratchQ)

    if (params.growthEnabled) {
      stepGrowth(B, scratchB, size, params.mu, params.K, params.DB, params.dx, params.dt)
    }

    currentTime += params.dt
  }

  return currentTime
}

/** Observe the current state without advancing time or mutating any buffers. */
export function summarizeGrid(grid: GridState, simTime: number): EngineSummary {
  const { A, Q, B } = grid
  let sumA = 0
  let activeCount = 0
  let biomassCount = 0
  for (let index = 0; index < A.length; index += 1) {
    sumA += A[index]

    if (B[index] <= BIOMASS_OCCUPIED_THRESHOLD) {
      continue
    }

    biomassCount += 1

    if (Q[index] >= QUORUM_ON_THRESHOLD) {
      activeCount += 1
    }
  }

  return {
    simTime,
    meanA: sumA / A.length,
    biomassActiveFraction: biomassCount === 0 ? 0 : activeCount / biomassCount,
  }
}
