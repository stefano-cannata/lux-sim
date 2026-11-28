import type { GridState, PresetId } from '../types/state'
import { createScenario } from './scenarios'

export type PresetOption = {
  id: PresetId
  label: string
  description: string
}

const PRESET_DEFINITIONS: Record<
  PresetId,
  {
    label: string
    description: string
    scenario: Parameters<typeof createScenario>[1]
  }
> = {
  S1: {
    label: 'S1: Single Biomass Patch',
    description: 'One dense central patch. Activation depends on grid size, parameters, and elapsed model time.',
    scenario: {
      colonies: [{ cx: 0.5, cy: 0.5, r: 0.16, density: 1 }],
    },
  },
  S2: {
    label: 'S2: Biomass + Central Quenching',
    description: 'Central quenching challenges activation inside one patch.',
    scenario: {
      colonies: [{ cx: 0.5, cy: 0.5, r: 0.16, density: 1 }],
      quenchingDisks: [{ cx: 0.5, cy: 0.5, r: 0.08, intensity: 0.2 }],
    },
  },
  S3: {
    label: 'S3: Two Biomass Patches + Barrier',
    description: 'Two patches separated by a quenching region. Its effect depends on grid size, parameters, and elapsed model time.',
    scenario: {
      colonies: [
        { cx: 0.28, cy: 0.5, r: 0.11, density: 1 },
        { cx: 0.72, cy: 0.5, r: 0.11, density: 1 },
      ],
      quenchingRects: [{ x0: 0.47, x1: 0.53, y0: 0.18, y1: 0.82, intensity: 0.2 }],
    },
  },
  S4: {
    label: 'S4: Close Small-Colony Pair',
    description: 'Two nearby small colonies. Compare with S5 at the same grid size, parameters, and model time; activation is not guaranteed.',
    scenario: {
      colonies: [
        { cx: 0.43, cy: 0.5, r: 0.06, density: 1 },
        { cx: 0.57, cy: 0.5, r: 0.06, density: 1 },
      ],
    },
  },
  S5: {
    label: 'S5: Far Small-Colony Pair',
    description: 'The same small colonies farther apart. Compare with S4 at the same settings; remaining OFF is not guaranteed.',
    scenario: {
      colonies: [
        { cx: 0.35, cy: 0.5, r: 0.06, density: 1 },
        { cx: 0.65, cy: 0.5, r: 0.06, density: 1 },
      ],
    },
  },
  S6: {
    label: 'S6: Seeded Growth',
    description: 'A tiny central seed. Enable growth to explore expansion; activation depends on grid size, parameters, and elapsed model time.',
    scenario: {
      colonies: [{ cx: 0.5, cy: 0.5, r: 0.02, density: 1 }],
    },
  },
}

export const PRESET_OPTIONS: PresetOption[] = Object.entries(PRESET_DEFINITIONS).map(
  ([id, definition]) => ({
    id: id as PresetId,
    label: definition.label,
    description: definition.description,
  }),
)

export function getPresetOption(presetId: PresetId): PresetOption {
  const definition = PRESET_DEFINITIONS[presetId]

  return {
    id: presetId,
    label: definition.label,
    description: definition.description,
  }
}

export function applyPreset(grid: GridState, presetId: PresetId): void {
  createScenario(grid, PRESET_DEFINITIONS[presetId].scenario)
}
