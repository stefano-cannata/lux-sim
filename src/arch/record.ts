import { createDefaultParams } from '../simulation/params'
import { screenToGridCell } from '../ui/controls'
import type { ChunkRecord, DrawRecord } from './env'
import { ARCH_KINDS, createArchitecture, type ArchConfig, type ArchKind } from './index'

declare const __SOURCE_INFO__: unknown

/**
 * Recording page for E4 (playback) and E6 (brush stroke), driven by scripts/bench/run.mjs:
 *
 *   /?record=<e4|e6>&arch=<kind>&n=<N>
 *
 * Protocol (blueprint v4 §6): the owning thread builds the start state (S1 + 200 K1 steps);
 * `warmup()` runs 1 s of paced playback, stops and resets to that start state; `begin()`
 * starts paced playback and recording; `end()` stops and returns every record. Timestamps
 * are epoch ms. E4 additionally records main-thread rAF callbacks (frame gaps); E6 does not,
 * because a main-thread rAF loop could itself change how pointer input is dispatched.
 */
export type EditRecord = {
  seq: number
  type: string
  /** Arrival time of the event, epoch ms (`timeOrigin + event.timeStamp`). */
  t0: number
  /** `performance.now() - event.timeStamp` at handler start. */
  handlerDelay: number
  /** Number of raw events merged into this dispatched event (getCoalescedEvents). */
  coalesced: number
  /** Arrival time of the earliest merged raw event, epoch ms. */
  firstT0: number
  x: number
  y: number
}

export type RecordResult = {
  kind: 'e4' | 'e6'
  arch: ArchKind
  size: number
  config: ArchConfig
  brushRadius: number
  source: unknown
  userAgent: string
  crossOriginIsolated: boolean
  devicePixelRatio: number
  canvasCssPx: number
  tBegin: number
  tEnd: number
  chunks: ChunkRecord[]
  draws: DrawRecord[]
  edits: EditRecord[]
  /** Main-thread rAF callbacks during the window (E4 only): callback time and rAF timestamp, epoch ms. */
  rafCallbacks: number[]
  rafTimestamps: number[]
  /** Visibility/focus problems seen during the window. */
  focusEvents: string[]
}

type Status = 'preparing' | 'ready' | 'warming' | 'warm' | 'recording' | 'done' | 'error'
type Recorder = {
  status: Status
  error?: string
  warmup: () => Promise<void>
  begin: () => Promise<number>
  end: () => Promise<RecordResult>
  canvasBox: () => { x: number; y: number; width: number; height: number }
}

const WARMUP_MS = 1000

export async function runRecordPage(search: URLSearchParams): Promise<void> {
  const kind = search.get('record') === 'e6' ? 'e6' : 'e4'
  const archName = search.get('arch') ?? ''
  if (!(ARCH_KINDS as readonly string[]).includes(archName)) throw new Error('Unknown arch: ' + archName)
  const arch = archName as ArchKind
  const size = Number(search.get('n'))
  if (!Number.isInteger(size) || size < 16) throw new Error('Bad grid size')
  const config: ArchConfig = { size, preset: 'S1', preAdvanceSteps: 200, params: createDefaultParams() }
  const brushRadius = Math.max(2, Math.round(size / 64))

  const root = document.querySelector<HTMLDivElement>('#app')!
  root.innerHTML = `
    <section style="padding:12px;font:13px system-ui;color:#dfe6f3;background:#0b0d12;min-height:100vh;box-sizing:border-box">
      <div id="label" style="margin-bottom:8px">${kind} · ${arch} · ${size}² · preparing</div>
      <canvas id="sim" style="display:block;width:720px;height:720px;image-rendering:pixelated;background:#08090c;touch-action:none"></canvas>
    </section>`
  const label = root.querySelector<HTMLDivElement>('#label')!
  const canvas = root.querySelector<HTMLCanvasElement>('#sim')!
  canvas.width = size
  canvas.height = size

  const recorder: Recorder = {
    status: 'preparing',
    warmup: async () => { throw new Error('not ready') },
    begin: async () => { throw new Error('not ready') },
    end: async () => { throw new Error('not ready') },
    canvasBox: () => {
      const box = canvas.getBoundingClientRect()
      return { x: box.x, y: box.y, width: box.width, height: box.height }
    },
  }
  ;(window as unknown as { __rec: Recorder }).__rec = recorder

  const handle = createArchitecture(arch, config, canvas)
  const origin = performance.timeOrigin
  let recording = false
  let seq = 0
  let edits: EditRecord[] = []
  let focusEvents: string[] = []
  const rafCallbacks: number[] = []
  const rafTimestamps: number[] = []
  let rafActive = false
  let tBegin = 0

  const onPointer = (event: PointerEvent) => {
    if (!recording) return
    const handlerStart = performance.now()
    if (event.type === 'pointermove' && !(event.buttons & 1)) return
    if (event.type === 'pointerdown') canvas.setPointerCapture(event.pointerId)
    const coalescedEvents = event.getCoalescedEvents?.() ?? []
    const first = coalescedEvents.length > 0 ? coalescedEvents[0].timeStamp : event.timeStamp
    const cell = screenToGridCell(size, canvas.clientWidth, event.offsetX, event.offsetY)
    seq += 1
    edits.push({ seq, type: event.type, t0: origin + event.timeStamp, handlerDelay: handlerStart - event.timeStamp,
      coalesced: Math.max(1, coalescedEvents.length), firstT0: origin + first, x: cell.x, y: cell.y })
    handle.paint({ seq, layer: 'B', x: cell.x, y: cell.y, radius: brushRadius, value: config.params.BPaint })
  }
  canvas.addEventListener('pointerdown', onPointer)
  canvas.addEventListener('pointermove', onPointer)

  const note = (what: string) => { if (recording) focusEvents.push(`${what} at ${(origin + performance.now() - tBegin).toFixed(0)} ms`) }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState !== 'visible') note('hidden') })
  window.addEventListener('blur', () => note('blur'))

  const rafLoop = (timestamp: number) => {
    if (!rafActive) return
    rafCallbacks.push(origin + performance.now())
    rafTimestamps.push(origin + timestamp)
    requestAnimationFrame(rafLoop)
  }

  try {
    await handle.ready
  } catch (error) {
    recorder.status = 'error'
    recorder.error = String(error)
    throw error
  }
  recorder.status = 'ready'
  label.textContent = `${kind} · ${arch} · ${size}² · ready`

  recorder.warmup = async () => {
    recorder.status = 'warming'
    handle.start()
    await new Promise(resolve => setTimeout(resolve, WARMUP_MS))
    await handle.stop()
    await handle.reset()
    recorder.status = 'warm'
    label.textContent = `${kind} · ${arch} · ${size}² · warm`
  }

  recorder.begin = async () => {
    if (!document.hasFocus()) focusEvents.push('unfocused at begin')
    if (document.visibilityState !== 'visible') focusEvents.push('hidden at begin')
    edits = []
    seq = 0
    recording = true
    recorder.status = 'recording'
    label.textContent = `${kind} · ${arch} · ${size}² · recording`
    tBegin = origin + performance.now()
    if (kind === 'e4') {
      rafActive = true
      requestAnimationFrame(rafLoop)
    }
    handle.start()
    return tBegin
  }

  recorder.end = async () => {
    const records = await handle.stop()
    const tEnd = origin + performance.now()
    rafActive = false
    recording = false
    if (!document.hasFocus()) focusEvents.push('unfocused at end')
    if (document.visibilityState !== 'visible') focusEvents.push('hidden at end')
    recorder.status = 'done'
    label.textContent = `${kind} · ${arch} · ${size}² · done`
    const result: RecordResult = {
      kind, arch, size, config, brushRadius,
      source: __SOURCE_INFO__,
      userAgent: navigator.userAgent,
      crossOriginIsolated,
      devicePixelRatio,
      canvasCssPx: canvas.clientWidth,
      tBegin, tEnd,
      chunks: records.chunks.filter(r => r.tEnd >= tBegin),
      draws: records.draws.filter(r => r.tEnd >= tBegin),
      edits,
      rafCallbacks: rafCallbacks.slice(),
      rafTimestamps: rafTimestamps.slice(),
      focusEvents,
    }
    focusEvents = []
    return result
  }
}
