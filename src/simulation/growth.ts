import { laplacianAt } from './diffusion'

export function stepGrowth(
  B: Float32Array,
  scratchB: Float32Array,
  size: number,
  mu: number,
  K: number,
  DB: number,
  dx: number,
  dt: number,
): void {
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const index = (y * size) + x
      const b = B[index]
      const logistic = mu * b * (1 - (b / K))
      const diffusion = DB * laplacianAt(B, size, x, y, dx)
      const next = b + (dt * (logistic + diffusion))
      scratchB[index] = Math.max(0, next)
    }
  }

  B.set(scratchB)
}
