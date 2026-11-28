import { vi } from 'vitest'

/** Run one browser frame: callbacks queued during it wait for the next frame. */
export function installAnimationHarness(beforeFrame: (timestamp: number) => void = () => {}) {
  let nextId = 0
  const callbacks = new Map<number, FrameRequestCallback>()
  const requestSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    const id = ++nextId
    callbacks.set(id, callback)
    return id
  })
  const cancelSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
    callbacks.delete(id)
  })

  return {
    get pendingFrames() { return callbacks.size },
    runFrame(timestamp: number) {
      beforeFrame(timestamp)
      for (const id of [...callbacks.keys()]) {
        const callback = callbacks.get(id)
        callbacks.delete(id)
        callback?.(timestamp)
      }
    },
    restore() {
      callbacks.clear()
      requestSpy.mockRestore()
      cancelSpy.mockRestore()
    },
  }
}
