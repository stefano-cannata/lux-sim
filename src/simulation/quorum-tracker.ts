export type QuorumSnapshot = {
  onFraction: number
  timeToQuorum: number | null
}

export type QuorumTracker = {
  observe: (simTime: number, onFraction: number) => void
  snapshot: () => QuorumSnapshot
  reset: () => void
  setThreshold: (threshold: number) => void
}

export function createQuorumTracker(initialThreshold: number): QuorumTracker {
  let threshold = initialThreshold
  let onFraction = 0
  let timeToQuorum: number | null = null

  return {
    observe(simTime, fraction) {
      onFraction = fraction

      if (timeToQuorum === null && fraction >= threshold) {
        timeToQuorum = simTime
      }
    },
    snapshot() {
      return { onFraction, timeToQuorum }
    },
    reset() {
      onFraction = 0
      timeToQuorum = null
    },
    setThreshold(next) {
      if (next === threshold) {
        return
      }

      threshold = next
      // A crossing for the previous threshold says nothing about the new one.
      // The caller observes the current state immediately after this change.
      timeToQuorum = null
    },
  }
}
