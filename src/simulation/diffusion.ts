function sampleNeumann(field: Float32Array, size: number, x: number, y: number): number {
  const clampedX = Math.max(0, Math.min(size - 1, x))
  const clampedY = Math.max(0, Math.min(size - 1, y))

  return field[(clampedY * size) + clampedX]
}

export function laplacianAt(field: Float32Array, size: number, x: number, y: number, dx: number): number {
  const center = sampleNeumann(field, size, x, y)
  const north = sampleNeumann(field, size, x, y - 1)
  const south = sampleNeumann(field, size, x, y + 1)
  const east = sampleNeumann(field, size, x + 1, y)
  const west = sampleNeumann(field, size, x - 1, y)

  return (north + south + east + west - (4 * center)) / (dx * dx)
}
