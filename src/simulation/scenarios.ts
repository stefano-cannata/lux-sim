import type { GridState } from '../types/state'

export type ColonySpec = {
  cx: number
  cy: number
  r: number
  density: number
}

export type QuenchingDiskSpec = {
  cx: number
  cy: number
  r: number
  intensity: number
}

export type QuenchingRectSpec = {
  x0: number
  x1: number
  y0: number
  y1: number
  intensity: number
}

export type ScenarioSpec = {
  colonies?: ColonySpec[]
  quenchingDisks?: QuenchingDiskSpec[]
  quenchingRects?: QuenchingRectSpec[]
}

function assertFinite(name: string, value: number): void {
  if (!Number.isFinite(value)) {
    throw new RangeError(`Invalid scenario spec: ${name} must be finite`)
  }
}

function assertNormalized(name: string, value: number): void {
  assertFinite(name, value)

  if (value < 0 || value > 1) {
    throw new RangeError(`Invalid scenario spec: ${name} must be between 0 and 1`)
  }
}

function validateColony(colony: ColonySpec, index: number): void {
  assertNormalized(`colonies[${index}].cx`, colony.cx)
  assertNormalized(`colonies[${index}].cy`, colony.cy)
  assertNormalized(`colonies[${index}].r`, colony.r)
  assertFinite(`colonies[${index}].density`, colony.density)

  if (colony.density < 0) {
    throw new RangeError(`Invalid scenario spec: colonies[${index}].density must be non-negative`)
  }
}

function validateQuenchingDisk(disk: QuenchingDiskSpec, index: number): void {
  assertNormalized(`quenchingDisks[${index}].cx`, disk.cx)
  assertNormalized(`quenchingDisks[${index}].cy`, disk.cy)
  assertNormalized(`quenchingDisks[${index}].r`, disk.r)
  assertFinite(`quenchingDisks[${index}].intensity`, disk.intensity)

  if (disk.intensity < 0) {
    throw new RangeError(`Invalid scenario spec: quenchingDisks[${index}].intensity must be non-negative`)
  }
}

function validateQuenchingRect(rect: QuenchingRectSpec, index: number): void {
  assertNormalized(`quenchingRects[${index}].x0`, rect.x0)
  assertNormalized(`quenchingRects[${index}].x1`, rect.x1)
  assertNormalized(`quenchingRects[${index}].y0`, rect.y0)
  assertNormalized(`quenchingRects[${index}].y1`, rect.y1)
  assertFinite(`quenchingRects[${index}].intensity`, rect.intensity)

  if (rect.x0 > rect.x1) {
    throw new RangeError(`Invalid scenario spec: quenchingRects[${index}].x0 must be <= x1`)
  }

  if (rect.y0 > rect.y1) {
    throw new RangeError(`Invalid scenario spec: quenchingRects[${index}].y0 must be <= y1`)
  }

  if (rect.intensity < 0) {
    throw new RangeError(`Invalid scenario spec: quenchingRects[${index}].intensity must be non-negative`)
  }
}

function validateScenarioSpec(spec: ScenarioSpec): void {
  spec.colonies?.forEach(validateColony)
  spec.quenchingDisks?.forEach(validateQuenchingDisk)
  spec.quenchingRects?.forEach(validateQuenchingRect)
}

function indexOf(size: number, x: number, y: number): number {
  return (y * size) + x
}

function clearScenarioLayers(grid: GridState): void {
  grid.A.fill(0)
  grid.Q.fill(0)
  grid.B.fill(0)
  grid.E.fill(0)
}

function fillDisk(
  layer: Float32Array,
  size: number,
  cx: number,
  cy: number,
  radius: number,
  value: number,
): void {
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = (x + 0.5) - cx
      const dy = (y + 0.5) - cy

      if ((dx * dx) + (dy * dy) <= radius * radius) {
        layer[indexOf(size, x, y)] = value
      }
    }
  }
}

function fillRect(
  layer: Float32Array,
  size: number,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  value: number,
): void {
  for (let y = Math.floor(y0); y < Math.ceil(y1); y += 1) {
    for (let x = Math.floor(x0); x < Math.ceil(x1); x += 1) {
      layer[indexOf(size, x, y)] = value
    }
  }
}

export function createScenario(grid: GridState, spec: ScenarioSpec): void {
  validateScenarioSpec(spec)

  const size = grid.size

  clearScenarioLayers(grid)

  for (const colony of spec.colonies ?? []) {
    fillDisk(
      grid.B,
      size,
      colony.cx * size,
      colony.cy * size,
      colony.r * size,
      colony.density,
    )
  }

  for (const disk of spec.quenchingDisks ?? []) {
    fillDisk(
      grid.E,
      size,
      disk.cx * size,
      disk.cy * size,
      disk.r * size,
      disk.intensity,
    )
  }

  for (const rect of spec.quenchingRects ?? []) {
    fillRect(
      grid.E,
      size,
      rect.x0 * size,
      rect.x1 * size,
      rect.y0 * size,
      rect.y1 * size,
      rect.intensity,
    )
  }
}
