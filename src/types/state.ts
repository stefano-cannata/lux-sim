export type PresetId = 'S1' | 'S2' | 'S3' | 'S4' | 'S5' | 'S6'

export type ModelParams = {
  D: number
  delta: number
  theta: number
  alpha0: number
  alpha1: number
  tau: number
  n: number
  BPaint: number
  EPaint: number
  dt: number
  dx: number
  quorumFraction: number
  growthEnabled: boolean
  mu: number
  K: number
  DB: number
}

export type GridState = {
  size: number
  A: Float32Array
  Q: Float32Array
  B: Float32Array
  E: Float32Array
  scratchA: Float32Array
  scratchQ: Float32Array
  scratchB: Float32Array
}
