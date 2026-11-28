/**
 * Indices of the cells within `radius` of (cx, cy), in row-major order. Only the
 * disk's bounding box is scanned, so a brush dab costs O(r²) instead of O(N²).
 */
export function collectDiskIndices(size: number, cx: number, cy: number, radius: number): Uint32Array {
  const indices: number[] = []
  const r2 = radius * radius
  const x0 = Math.max(0, Math.ceil(cx - radius))
  const x1 = Math.min(size - 1, Math.floor(cx + radius))
  const y0 = Math.max(0, Math.ceil(cy - radius))
  const y1 = Math.min(size - 1, Math.floor(cy + radius))

  for (let y = y0; y <= y1; y += 1) {
    const dy = y - cy
    for (let x = x0; x <= x1; x += 1) {
      const dx = x - cx

      if ((dx * dx) + (dy * dy) <= r2) {
        indices.push((y * size) + x)
      }
    }
  }

  return new Uint32Array(indices)
}

/**
 * Dab centres along a drag segment, from `from` (exclusive, already painted) to `to`
 * (inclusive), at most max(1, radius/2) cells apart, so a fast drag leaves no gaps.
 */
export function strokeCells(from: { x: number; y: number }, to: { x: number; y: number }, radius: number): Array<{ x: number; y: number }> {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const steps = Math.ceil(Math.hypot(dx, dy) / Math.max(1, radius / 2))
  const cells: Array<{ x: number; y: number }> = []
  for (let i = 1; i <= steps; i += 1) {
    cells.push({ x: Math.round(from.x + (dx * i) / steps), y: Math.round(from.y + (dy * i) / steps) })
  }
  return cells
}

export function screenToGridCell(gridSize: number, canvasPixels: number, clientX: number, clientY: number) {
  return {
    x: Math.max(0, Math.min(gridSize - 1, Math.floor((clientX / canvasPixels) * gridSize))),
    y: Math.max(0, Math.min(gridSize - 1, Math.floor((clientY / canvasPixels) * gridSize))),
  }
}
