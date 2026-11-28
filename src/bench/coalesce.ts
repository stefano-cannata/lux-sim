import { createDefaultParams } from '../simulation/params'
import { ARCH_KINDS, createArchitecture, type ArchKind } from '../arch/index'

/**
 * Pointer-dispatch probe (`/?bench=coalesce&mode=<mode>`), driven by scripts/bench/run.mjs.
 *
 * The runner sends a randomly phased stream of mouse moves and some discrete clicks while the
 * main thread is in one of these conditions:
 *   idle         nothing scheduled
 *   raf          an empty requestAnimationFrame loop (the main thread produces frames)
 *   busy         back-to-back 47 ms + 23 ms tasks, the second updating a canvas
 *                (shape of Main-Direct at 2048²)
 *   main-direct | w-transfer | w-offscreen   the real architecture at 256², playing
 * For every dispatched event it records arrival (`event.timeStamp`), handler start and the
 * number of coalesced raw events, so the runner can compare move vs click dispatch delays.
 */
type ProbeEvent = { type: string; timeStamp: number; handlerStart: number; coalesced: number }
type Probe = { mode: string; ready: boolean; events: ProbeEvent[]; raf: number[]; rafTs: number[]; clear: () => void; box: () => DOMRect }

const MODES = ['idle', 'raf', 'busy', ...ARCH_KINDS] as const

export async function runCoalesceProbe(search: URLSearchParams): Promise<void> {
  const mode = (MODES as readonly string[]).includes(search.get('mode') ?? '') ? search.get('mode')! : 'idle'
  const root = document.querySelector<HTMLDivElement>('#app')!
  root.innerHTML = `<section style="padding:12px;font:13px system-ui;color:#dfe6f3;background:#0b0d12;min-height:100vh;box-sizing:border-box">
    <div style="margin-bottom:8px">pointer dispatch probe · ${mode}</div>
    <canvas id="target" style="display:block;width:600px;height:600px;background:#141820;touch-action:none"></canvas></section>`
  const target = root.querySelector<HTMLCanvasElement>('#target')!
  target.width = 256
  target.height = 256
  const probe: Probe = { mode, ready: false, events: [], raf: [], rafTs: [], clear() { this.events = []; this.raf = []; this.rafTs = [] },
    box: () => target.getBoundingClientRect() }
  ;(window as unknown as { __probe: Probe }).__probe = probe

  const record = (event: PointerEvent) => {
    const handlerStart = performance.now()
    probe.events.push({ type: event.type, timeStamp: event.timeStamp, handlerStart,
      coalesced: Math.max(1, event.getCoalescedEvents?.().length ?? 1) })
  }
  target.addEventListener('pointermove', record)
  target.addEventListener('pointerdown', record)

  if (mode === 'raf') {
    const loop = (ts: number) => {
      probe.raf.push(performance.now())
      probe.rafTs.push(ts)
      requestAnimationFrame(loop)
    }
    requestAnimationFrame(loop)
  } else if (mode === 'busy') {
    const ctx = target.getContext('2d')!
    const channel = new MessageChannel()
    let phase = 0
    const spin = (ms: number) => { const end = performance.now() + ms; while (performance.now() < end) { /* busy */ } }
    channel.port1.onmessage = () => {
      if (phase === 0) spin(47)
      else {
        spin(23)
        ctx.fillStyle = `hsl(${(performance.now() / 10) % 360} 40% 30%)`
        ctx.fillRect(0, 0, 256, 256)
      }
      phase = 1 - phase
      channel.port2.postMessage(null)
    }
    channel.port2.postMessage(null)
  } else if ((ARCH_KINDS as readonly string[]).includes(mode)) {
    const arch = createArchitecture(mode as ArchKind, { size: 256, preset: 'S1', preAdvanceSteps: 200, params: createDefaultParams() }, target)
    await arch.ready
    arch.start()
  }
  probe.ready = true
}
