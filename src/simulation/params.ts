import type { ModelParams } from '../types/state'

export const GRID_SIZES = [64, 128, 256, 512, 1024] as const

export function createDefaultParams(): ModelParams {
  return {
    D: 0.9,
    delta: 0.015,
    theta: 0.34,
    alpha0: 0.0045,
    alpha1: 0.11,
    tau: 8.0,
    n: 4,
    BPaint: 1.0,
    EPaint: 0.2,
    dt: 0.1,
    dx: 1.0,
    quorumFraction: 0.02,
    growthEnabled: false,
    mu: 0.05,
    K: 1.0,
    DB: 0.01,
  }
}
