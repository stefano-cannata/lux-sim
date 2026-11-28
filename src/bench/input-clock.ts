/**
 * Phase-1 input-clock probe (`/?bench=input-clock`).
 *
 * The runner arms a main-thread block (busy wait), dispatches a pointer event while
 * the thread is blocked, and then reads back what the page saw. If `event.timeStamp`
 * lies near the dispatch time (inside the block) rather than near the handler start
 * (after the block), the browser stamps input on arrival and `handlerStart -
 * timeStamp` measures the queueing delay we need for E6.
 */
type Seen = { type: string; timeStamp: number; handlerStart: number }
type EventEntry = { name: string; startTime: number; processingStart: number; processingEnd: number; duration: number }
type Probe = {
  arm: (blockMs: number, delayMs?: number) => void
  blocks: { start: number; end: number }[]
  seen: Seen[]
  entries: EventEntry[]
  reset: () => void
  timeOrigin: number
}

export function runInputClockProbe(): void {
  const root = document.querySelector('#app')!
  root.innerHTML = `<section style="font:14px system-ui;padding:16px;background:#111;color:#ddd;min-height:100vh">
    <h1 style="font-size:18px">Input clock probe</h1>
    <div id="target" style="width:320px;height:320px;background:#264;display:grid;place-items:center">target</div></section>`
  const target = root.querySelector<HTMLElement>('#target')!
  const probe: Probe = {
    blocks: [], seen: [], entries: [], timeOrigin: performance.timeOrigin,
    arm(blockMs, delayMs = 0) {
      const channel = new MessageChannel()
      channel.port1.onmessage = () => {
        channel.port1.close()
        const start = performance.now()
        while (performance.now() - start < blockMs) { /* deliberately block the main thread */ }
        probe.blocks.push({ start, end: performance.now() })
      }
      if (delayMs > 0) setTimeout(() => channel.port2.postMessage(null), delayMs)
      else channel.port2.postMessage(null)
    },
    reset() { probe.blocks = []; probe.seen = []; probe.entries = [] },
  }
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'click', 'pointermove', 'mousemove']) {
    target.addEventListener(type, event => {
      probe.seen.push({ type, timeStamp: event.timeStamp, handlerStart: performance.now() })
    })
  }
  try {
    new PerformanceObserver(list => {
      for (const e of list.getEntries() as PerformanceEventTiming[]) {
        probe.entries.push({ name: e.name, startTime: e.startTime, processingStart: e.processingStart,
          processingEnd: e.processingEnd, duration: e.duration })
      }
    }).observe({ type: 'event', buffered: true, durationThreshold: 16 } as PerformanceObserverInit)
  } catch { /* Event Timing unsupported */ }
  ;(window as unknown as { __probe: Probe }).__probe = probe
}
