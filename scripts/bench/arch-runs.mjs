// E4 / E6 / pointer-dispatch drivers for scripts/bench/run.mjs (blueprint v4 §6, §8.4).
//
// Every run is a fresh page load of /?record=<e4|e6>&arch=<kind>&n=<N>: the owning thread builds
// the start state (S1 + 200 K1 steps), the page runs a 1 s paced warmup and resets, then records
// one window. E6 drives a 10 s constant-angular-velocity circle of radius 0.25 N at 60 events/s
// through CDP. Events are sent on a fixed wall-clock schedule without waiting for acknowledgement,
// so a busy page cannot slow the stroke down; Chrome merges moves exactly as it would merge
// moves from a real mouse.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { setTimeout as sleep } from 'node:timers/promises'

export const ARCHS = ['main-direct', 'w-transfer', 'w-offscreen']
export const DEFAULT_GRIDS = [768, 1024, 1120, 2048]
const MAX_ATTEMPTS = 3
const STROKE_TAIL_MS = 500

function saveCompact(outDir, name, data) {
  mkdirSync(outDir, { recursive: true })
  const file = join(outDir, `${name}.json`)
  writeFileSync(file, JSON.stringify(data))
  return file
}

/** Deterministic PRNG so probe schedules are reproducible. */
function mulberry32(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Send `events` ([{ at, type, x, y, buttons }], `at` in ms from start) on schedule, without awaiting acks. */
async function dispatchSchedule(cdp, events) {
  const pending = []
  const lateness = []
  const errors = []
  const start = performance.now()
  for (const event of events) {
    const target = start + event.at
    const wait = target - performance.now()
    if (wait > 0) await sleep(wait)
    lateness.push(performance.now() - target)
    pending.push(cdp.send('Input.dispatchMouseEvent', {
      type: event.type, x: event.x, y: event.y, button: 'left', buttons: event.buttons,
      clickCount: event.type === 'mouseMoved' ? 0 : 1,
    }).catch(error => errors.push(String(error))))
  }
  await Promise.all(pending)
  lateness.sort((a, b) => a - b)
  return { sent: events.length, latenessP50: lateness[lateness.length >> 1], latenessMax: lateness.at(-1), errors }
}

export function strokeEvents(box, durationMs = 10000, rate = 60) {
  const cx = box.x + box.width / 2
  const cy = box.y + box.height / 2
  const radius = 0.25 * box.width
  const at = t => ({ x: cx + radius * Math.cos((2 * Math.PI * t) / durationMs), y: cy + radius * Math.sin((2 * Math.PI * t) / durationMs) })
  const count = Math.round((durationMs / 1000) * rate)
  const events = [{ at: 0, type: 'mousePressed', buttons: 1, ...at(0) }]
  for (let i = 1; i <= count; i += 1) {
    const t = (i * 1000) / rate
    events.push({ at: t, type: 'mouseMoved', buttons: 1, ...at(t) })
  }
  events.push({ at: durationMs + 1, type: 'mouseReleased', buttons: 0, ...at(durationMs) })
  return events
}

async function oneArchRun(page, cdp, port, exp, arch, n, windowMs) {
  await page.goto(`http://localhost:${port}/?record=${exp}&arch=${arch}&n=${n}`)
  await page.bringToFront()
  await page.waitForFunction(() => window.__rec && ['ready', 'error'].includes(window.__rec.status), null, { timeout: 180000 })
  const status = await page.evaluate(() => ({ status: window.__rec.status, error: window.__rec.error }))
  if (status.status === 'error') throw new Error(status.error)
  await page.evaluate(() => window.__rec.warmup())
  const box = await page.evaluate(() => window.__rec.canvasBox())
  await page.evaluate(() => window.__rec.begin())
  let stroke = null
  if (exp === 'e4') await sleep(windowMs)
  else {
    stroke = await dispatchSchedule(cdp, strokeEvents(box, windowMs))
    await sleep(STROKE_TAIL_MS)
  }
  const result = await page.evaluate(() => window.__rec.end())
  const invalid = [...result.focusEvents]
  if (stroke?.errors.length) invalid.push(...stroke.errors.map(e => 'cdp: ' + e))
  return { valid: invalid.length === 0, invalid, stroke, result }
}

export async function runArchExperiment(exp, { page, context, port, args, metadata, outDir }) {
  const grids = args.grids ? String(args.grids).split(',').map(Number) : DEFAULT_GRIDS
  const archs = args.archs ? String(args.archs).split(',') : ARCHS
  const reps = Number(args.reps ?? 5)
  const windowMs = Number(args.window ?? (exp === 'e4' ? 20 : 10)) * 1000
  const cdp = await context.newCDPSession(page)
  const config = { exp, grids, archs, reps, windowMs, strokeTailMs: exp === 'e6' ? STROKE_TAIL_MS : 0,
    order: 'rep-major; within a rep, grids ascending and architectures rotated by (rep + grid index)' }
  const runs = []
  const total = grids.length * archs.length * reps
  for (let rep = 0; rep < reps; rep += 1) {
    for (const [gi, n] of grids.entries()) {
      const shift = (rep + gi) % archs.length
      const order = [...archs.slice(shift), ...archs.slice(0, shift)]
      for (const arch of order) {
        let run
        for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
          run = { exp, arch, n, rep, attempt, ...(await oneArchRun(page, cdp, port, exp, arch, n, windowMs)) }
          if (run.valid) break
          console.warn(`  invalid (${run.invalid.join('; ')}), retrying`)
        }
        runs.push(run)
        const r = run.result
        const steps = 2 * r.chunks.filter(c => c.tEnd <= r.tEnd).length
        console.log(`[${runs.length}/${total}] ${exp} rep ${rep + 1} ${n}² ${arch}: ~${(steps / ((r.tEnd - r.tBegin) / 1000)).toFixed(1)} SPS, ${r.draws.length} draws, ${r.edits.length} edits${run.valid ? '' : ' INVALID'}`)
        saveCompact(outDir, exp, { metadata, config, runs })
        await sleep(500)
      }
    }
  }
  return runs
}

export const PROBE_MODES = ['idle', 'raf', 'busy', 'main-direct', 'w-transfer', 'w-offscreen']

export async function runCoalesceProbe({ page, context, port, args, metadata, outDir }) {
  const modes = args.modes ? String(args.modes).split(',') : PROBE_MODES
  const reps = Number(args.reps ?? 2)
  const awaitedModes = args['awaited-modes'] ? String(args['awaited-modes']).split(',') : ['idle', 'w-transfer', 'w-offscreen']
  const cdp = await context.newCDPSession(page)
  const random = mulberry32(20261118)
  const runs = []
  for (let rep = 0; rep < reps; rep += 1) {
    const order = rep % 2 === 0 ? modes : [...modes].reverse()
    for (const mode of order) {
      await page.goto(`http://localhost:${port}/?bench=coalesce&mode=${mode}`)
      await page.bringToFront()
      await page.waitForFunction(() => window.__probe?.ready, null, { timeout: 60000 })
      await sleep(1000)
      const box = await page.evaluate(() => { const b = window.__probe.box(); return { x: b.x, y: b.y, width: b.width, height: b.height } })
      await page.evaluate(() => window.__probe.clear())
      const point = () => ({ x: box.x + box.width * (0.1 + 0.8 * random()), y: box.y + box.height * (0.1 + 0.8 * random()) })
      // A drag of 300 moves with random 20–45 ms gaps, so arrivals fall at random phases of the frame.
      const moves = [{ at: 0, type: 'mousePressed', buttons: 1, ...point() }]
      let t = 0
      for (let i = 0; i < 300; i += 1) { t += 20 + 25 * random(); moves.push({ at: t, type: 'mouseMoved', buttons: 1, ...point() }) }
      moves.push({ at: t + 20, type: 'mouseReleased', buttons: 0, ...point() })
      const moveSend = await dispatchSchedule(cdp, moves)
      await sleep(300)
      // 30 discrete clicks with random 120–250 ms gaps.
      const taps = []
      t = 0
      for (let i = 0; i < 30; i += 1) {
        t += 120 + 130 * random()
        const p = point()
        taps.push({ at: t, type: 'mousePressed', buttons: 1, ...p }, { at: t + 30, type: 'mouseReleased', buttons: 0, ...p })
      }
      const tapSend = await dispatchSchedule(cdp, taps)
      await sleep(300)
      const data = await page.evaluate(() => ({ events: window.__probe.events, raf: window.__probe.raf, rafTs: window.__probe.rafTs,
        visible: document.visibilityState, focus: document.hasFocus() }))
      const moved = data.events.filter(e => e.type === 'pointermove')
      const downs = data.events.filter(e => e.type === 'pointerdown')
      const med = xs => { const s = [...xs].sort((a, b) => a - b); return s[s.length >> 1] }
      console.log(`coalesce rep ${rep + 1} ${mode}: ${moved.length} moves (median delay ${med(moved.map(e => e.handlerStart - e.timeStamp))?.toFixed(1)} ms), ${downs.length} downs (median ${med(downs.map(e => e.handlerStart - e.timeStamp))?.toFixed(1)} ms)`)
      runs.push({ mode, rep, sending: 'scheduled', moveSend, tapSend, ...data })
      saveCompact(outDir, 'coalesce', { metadata, config: { modes, reps, awaitedModes, seed: 20261118 }, runs })

      if (awaitedModes.includes(mode)) {
        // Sending pattern of the first smoke check: Playwright mouse.move awaited (it resolves when
        // the renderer acknowledges the event), then a 16 ms sleep. Arrivals are then tied to the
        // previous event's dispatch instead of falling at random frame phases.
        await page.evaluate(() => window.__probe.clear())
        const start = point()
        await page.mouse.move(start.x, start.y)
        await page.mouse.down()
        for (let i = 0; i < 300; i += 1) {
          const p = point()
          await page.mouse.move(p.x, p.y)
          await sleep(16)
        }
        await page.mouse.up()
        await sleep(300)
        const awaited = await page.evaluate(() => ({ events: window.__probe.events, raf: window.__probe.raf, rafTs: window.__probe.rafTs,
          visible: document.visibilityState, focus: document.hasFocus() }))
        const am = awaited.events.filter(e => e.type === 'pointermove')
        console.log(`coalesce rep ${rep + 1} ${mode}+awaited: ${am.length} moves (median delay ${med(am.map(e => e.handlerStart - e.timeStamp))?.toFixed(1)} ms)`)
        runs.push({ mode: `${mode}+awaited`, rep, sending: 'awaited', moveSend: { sent: 302 }, tapSend: null, ...awaited })
        saveCompact(outDir, 'coalesce', { metadata, config: { modes, reps, awaitedModes, seed: 20261118 }, runs })
      }
    }
  }
  return runs
}
