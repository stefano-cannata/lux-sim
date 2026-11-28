import type { GridState, ModelParams } from '../types/state'
import { laplacianAt } from './diffusion'
import { QUENCHING_DEGRADATION_SCALE, stepEngine } from './engine'
import { stepGrowth } from './growth'

/**
 * Kernel ladder for experiment E2.
 *
 * - K0        the original `stepEngine` (reference oracle).
 * - K0_noPow  identical to K0 except that `A ** n` inside the Hill function is
 *             evaluated by repeated multiplication for integer n in 1..8.
 * - K1        K0_noPow numerics plus `theta ** n` hoisting, loop peeling
 *             (branchless interior, clamped borders) and O(1) buffer swapping.
 *
 * Equivalence rules (enforced by kernels.test.ts):
 * - K1 is bit-identical to K0_noPow for finite inputs: every floating-point
 *   operation is performed in the same order on the same operands.
 * - K0_noPow differs from K0 only by the rounding of `A ** n` versus repeated
 *   multiplication (at most a few ulp of the Hill term per step), so the two are
 *   compared with a small absolute tolerance rather than bitwise.
 */
export type KernelId = 'K0' | 'K0_noPow' | 'K1'
export const KERNEL_IDS: readonly KernelId[] = ['K0', 'K0_noPow', 'K1']

export type Kernel = (grid: GridState, params: ModelParams, stepCount: number, simTime?: number) => number

/** `a ** n` by repeated multiplication for integer n in 1..8, `**` otherwise. */
export function fastPow(a: number, n: number): number {
  switch (n) {
    case 1: return a
    case 2: return a * a
    case 3: return (a * a) * a
    case 4: { const a2 = a * a; return a2 * a2 }
    case 5: { const a2 = a * a; return (a2 * a2) * a }
    case 6: { const a2 = a * a; return (a2 * a2) * a2 }
    case 7: { const a2 = a * a; return ((a2 * a2) * a2) * a }
    case 8: { const a2 = a * a; const a4 = a2 * a2; return a4 * a4 }
    default: return a ** n
  }
}

function hillNoPow(A: number, theta: number, n: number): number {
  let aPow: number
  if (n === 4) {
    const a2 = A * A
    aPow = a2 * a2
  } else {
    aPow = fastPow(A, n)
  }
  const tPow = theta ** n

  return aPow === 0 && tPow === 0 ? 0 : aPow / (aPow + tPow)
}

function updateQNoPow(A: number, currentQ: number, dt: number, theta: number, n: number, tau: number): number {
  const next = currentQ + ((dt * (hillNoPow(A, theta, n) - currentQ)) / tau)

  return Math.min(1, Math.max(0, next))
}

/** Byte-for-byte copy of `stepEngine`, with only the Hill power evaluation changed. */
export function stepK0NoPow(grid: GridState, params: ModelParams, stepCount: number, simTime = 0): number {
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
        scratchQ[index] = updateQNoPow(nextSignal, q, params.dt, params.theta, params.n, params.tau)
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

/** Interior rows [1, size-2] for n = 4, written as a closure-free function so V8 keeps every operand in registers. */
function interiorN4(A: Float32Array, Q: Float32Array, B: Float32Array, E: Float32Array,
  nextA: Float32Array, nextQ: Float32Array, size: number,
  D: number, dx2: number, dt: number, alpha0: number, alpha1: number, delta: number, tPow: number, tau: number): void {
  const last = size - 1
  for (let y = 1; y < last; y += 1) {
    const rowEnd = (y * size) + last
    for (let index = (y * size) + 1; index < rowEnd; index += 1) {
      const a = A[index]
      const q = Q[index]
      const diffusion = D * ((A[index - size] + A[index + size] + A[index + 1] + A[index - 1] - (4 * a)) / dx2)
      const production = B[index] * (alpha0 + (alpha1 * q))
      const decay = (delta + (QUENCHING_DEGRADATION_SCALE * E[index])) * a
      const s = a + (dt * (diffusion + production - decay))
      const nextSignal = Math.max(0, s)
      nextA[index] = nextSignal
      const a2 = nextSignal * nextSignal
      const aPow = a2 * a2
      const h = aPow === 0 && tPow === 0 ? 0 : aPow / (aPow + tPow)
      const nq = q + ((dt * (h - q)) / tau)
      nextQ[index] = Math.min(1, Math.max(0, nq))
    }
  }
}

/** One cell with explicit (Neumann-clamped) neighbours; used for borders and generic n. */
function cellAt(A: Float32Array, Q: Float32Array, B: Float32Array, E: Float32Array,
  nextA: Float32Array, nextQ: Float32Array, index: number,
  north: number, south: number, east: number, west: number, p: ModelParams, dx2: number, tPow: number): void {
  const a = A[index]
  const q = Q[index]
  const diffusion = p.D * ((north + south + east + west - (4 * a)) / dx2)
  const production = B[index] * (p.alpha0 + (p.alpha1 * q))
  const decay = (p.delta + (QUENCHING_DEGRADATION_SCALE * E[index])) * a
  const s = a + (p.dt * (diffusion + production - decay))
  const nextSignal = Math.max(0, s)
  nextA[index] = nextSignal
  const aPow = fastPow(nextSignal, p.n)
  const h = aPow === 0 && tPow === 0 ? 0 : aPow / (aPow + tPow)
  const nq = q + ((p.dt * (h - q)) / p.tau)
  nextQ[index] = Math.min(1, Math.max(0, nq))
}

function clampedCell(A: Float32Array, Q: Float32Array, B: Float32Array, E: Float32Array,
  nextA: Float32Array, nextQ: Float32Array, size: number, x: number, y: number, p: ModelParams, dx2: number, tPow: number): void {
  const xm = x > 0 ? x - 1 : 0
  const xp = x < size - 1 ? x + 1 : size - 1
  const ym = y > 0 ? y - 1 : 0
  const yp = y < size - 1 ? y + 1 : size - 1
  cellAt(A, Q, B, E, nextA, nextQ, (y * size) + x,
    A[(ym * size) + x], A[(yp * size) + x], A[(y * size) + xp], A[(y * size) + xm], p, dx2, tPow)
}

/**
 * Tuned kernel. Swaps `grid.A <-> grid.scratchA` and `grid.Q <-> grid.scratchQ`
 * at the end of every step, so callers must re-read `grid.A`/`grid.Q` after a call
 * instead of holding on to the previous array references.
 */
export function stepK1(grid: GridState, params: ModelParams, stepCount: number, simTime = 0): number {
  const size = grid.size
  const { B, E, scratchB } = grid
  const dx2 = params.dx * params.dx
  const tPow = params.theta ** params.n
  const fastInterior = params.n === 4
  let currentTime = simTime

  for (let step = 0; step < stepCount; step += 1) {
    const A = grid.A
    const Q = grid.Q
    const nextA = grid.scratchA
    const nextQ = grid.scratchQ
    const last = size - 1

    if (size < 3) {
      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) clampedCell(A, Q, B, E, nextA, nextQ, size, x, y, params, dx2, tPow)
      }
    } else {
      for (let x = 0; x < size; x += 1) {
        clampedCell(A, Q, B, E, nextA, nextQ, size, x, 0, params, dx2, tPow)
        clampedCell(A, Q, B, E, nextA, nextQ, size, x, last, params, dx2, tPow)
      }
      for (let y = 1; y < last; y += 1) {
        clampedCell(A, Q, B, E, nextA, nextQ, size, 0, y, params, dx2, tPow)
        clampedCell(A, Q, B, E, nextA, nextQ, size, last, y, params, dx2, tPow)
      }
      if (fastInterior) {
        interiorN4(A, Q, B, E, nextA, nextQ, size, params.D, dx2, params.dt,
          params.alpha0, params.alpha1, params.delta, tPow, params.tau)
      } else {
        for (let y = 1; y < last; y += 1) {
          const rowEnd = (y * size) + last
          for (let index = (y * size) + 1; index < rowEnd; index += 1) {
            cellAt(A, Q, B, E, nextA, nextQ, index, A[index - size], A[index + size], A[index + 1], A[index - 1],
              params, dx2, tPow)
          }
        }
      }
    }

    grid.A = nextA
    grid.scratchA = A
    grid.Q = nextQ
    grid.scratchQ = Q

    if (params.growthEnabled) {
      stepGrowth(B, scratchB, size, params.mu, params.K, params.DB, params.dx, params.dt)
    }

    currentTime += params.dt
  }

  return currentTime
}

export const KERNELS: Record<KernelId, Kernel> = {
  K0: stepEngine,
  K0_noPow: stepK0NoPow,
  K1: stepK1,
}
