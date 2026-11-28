import { describe, expect, it } from 'vitest'
import { laplacianAt } from './diffusion'

describe('laplacianAt', () => {
  it('returns a negative value at a central spike', () => {
    const size = 3
    const field = new Float32Array([
      0, 0, 0,
      0, 1, 0,
      0, 0, 0,
    ])

    expect(laplacianAt(field, size, 1, 1, 1)).toBe(-4)
  })
})
