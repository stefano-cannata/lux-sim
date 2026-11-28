/** Playback speed tiers of the interactive app, in numerical steps per real second. */
export const SPEED_TIERS = [5, 10, 20, 30, 60, 120, 180, 240] as const

export type SpeedTier = (typeof SPEED_TIERS)[number]

export function getSpeedTier(inputValue: number): SpeedTier {
  const clampedIndex = Math.min(Math.max(inputValue, 1), SPEED_TIERS.length) - 1

  return SPEED_TIERS[clampedIndex]
}

function formatRate(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1)
}

export function formatSpeedReadout(stepsPerSecond: SpeedTier, dt: number): string {
  return `${stepsPerSecond} steps/s | ${formatRate(stepsPerSecond * dt)} tu/s`
}
