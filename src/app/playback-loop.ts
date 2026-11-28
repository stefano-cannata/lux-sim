/**
 * Interactive-app playback: one requestAnimationFrame loop that targets a number of
 * numerical steps per real second and renders once per frame.
 *
 * This loop only drives the interactive demo at `/`. The measured architectures
 * (`src/arch/`) use their own chunk pacer with the common overload policy.
 */
export function advanceStepBudget(
  elapsedMs: number,
  accumulatorSteps: number,
  targetSps: number,
  maxCatchUp: number,
): { steps: number; accumulatorSteps: number } {
  if (targetSps <= 0) {
    return { steps: 0, accumulatorSteps: 0 }
  }

  const pendingSteps = accumulatorSteps + ((elapsedMs * targetSps) / 1000)
  const dueSteps = Math.floor(pendingSteps)

  return {
    steps: Math.min(dueSteps, maxCatchUp),
    // Drop overdue whole steps; retain only fractional progress. A long gap
    // or sustained overload must not create a backlog of future catch-up work.
    accumulatorSteps: pendingSteps - dueSteps,
  }
}

export function createPlaybackLoop(
  step: (steps: number) => void,
  render: () => void,
  targetSps: () => number,
  maxCatchUp: number,
): { play: () => void; pause: () => void } {
  let rafId = 0
  let playing = false
  let previous: number | null = null
  let accumulatorSteps = 0

  const frame = (timestamp: number) => {
    if (!playing) {
      return
    }

    const elapsed = previous === null ? 0 : timestamp - previous
    previous = timestamp
    const budget = advanceStepBudget(elapsed, accumulatorSteps, targetSps(), maxCatchUp)
    accumulatorSteps = budget.accumulatorSteps
    if (budget.steps > 0) {
      step(budget.steps)
    }

    render()
    if (playing) rafId = requestAnimationFrame(frame)
  }

  return {
    play() {
      if (playing) {
        return
      }

      playing = true
      previous = null
      accumulatorSteps = 0
      rafId = requestAnimationFrame(frame)
    },
    pause() {
      if (!playing) {
        return
      }

      playing = false
      cancelAnimationFrame(rafId)
    },
  }
}
