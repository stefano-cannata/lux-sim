#!/usr/bin/env node
// Summarize E4 / E6 / pointer-dispatch probe runs against the calibrated cost model.
//
//   node scripts/bench/analyze-arch.mjs results/<run-dir> [--calibration=results/<run-dir>/calibration.json]
//
// Reads e4.json, e6.json and coalesce.json (whichever exist) and writes arch-summary.md and
// arch-summary.json into the same directory. Per-run metrics are computed first; tables show the
// median over valid repetitions with the [min–max] range across repetitions.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = process.argv[2]
if (!dir) { console.error('usage: analyze-arch.mjs <results-dir> [--calibration=..]'); process.exit(2) }
const args = Object.fromEntries(process.argv.slice(3).map(a => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true] }))
const calibrationPath = String(args.calibration ?? join(dir, 'calibration.json'))
const calibration = JSON.parse(readFileSync(calibrationPath, 'utf8'))
const ARCHS = ['main-direct', 'w-transfer', 'w-offscreen']
const TARGET_SPS = 120

// ---------- statistics ----------
const sorted = xs => [...xs].sort((a, b) => a - b)
function quantile(xs, q) {
  if (xs.length === 0) return NaN
  const s = sorted(xs)
  const pos = (s.length - 1) * q
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  return s[lo] + (s[hi] - s[lo]) * (pos - lo)
}
const median = xs => quantile(xs, 0.5)
const mean = xs => xs.reduce((a, b) => a + b, 0) / xs.length
const diffs = xs => xs.slice(1).map((x, i) => x - xs[i])

// ---------- cost model ----------
function cost(term, n) {
  const m = calibration.model[term]
  return m.a + (m.bPerMegacell * n * n) / 1e6
}
export function predict(n) {
  const c = cost('c', n), s = cost('s', n), p = cost('p', n), rMain = cost('rMain', n), rWorker = cost('rWorker', n)
  const cap = ms => Math.min(TARGET_SPS, 2000 / ms)
  return {
    c, s, p, rMain, rWorker,
    sps: { 'main-direct': cap(2 * c + s + rMain), 'w-transfer': cap(2 * c + s + p), 'w-offscreen': cap(2 * c + s + rWorker) },
    chunkMs: { 'main-direct': 2 * c + s, 'w-transfer': 2 * c + s + p, 'w-offscreen': 2 * c + s },
    drawMs: { 'main-direct': rMain, 'w-transfer': rMain, 'w-offscreen': rWorker },
    maxMainTaskMs: { 'main-direct': 2 * c + s, 'w-transfer': rMain, 'w-offscreen': 0 },
    demandPct: {
      'main-direct': (120 * c + 60 * (s + rMain)) / 10,
      'w-transfer': (120 * c + 60 * (s + p)) / 10,
      'w-offscreen': (120 * c + 60 * (s + rWorker)) / 10,
    },
  }
}

// ---------- per-run metrics ----------
const within = (records, t0, t1) => records.filter(r => r.tEnd >= t0 && r.tEnd <= t1)

// E6 is compared with the first 10 s of each E4 run: the same length as the stroke and from the
// same start state. Drawing cost changes as the state evolves, so the full 20 s E4 window is not a
// like-for-like control for the 10 s stroke.
const MATCHED_MS = 10000

function e4Metrics(r) {
  const seconds = (r.tEnd - r.tBegin) / 1000
  const chunks = within(r.chunks, r.tBegin, r.tEnd)
  const draws = within(r.draws, r.tBegin, r.tEnd)
  const gaps = diffs(r.rafCallbacks)
  const matchedEnd = r.tBegin + MATCHED_MS
  return {
    sps: (2 * chunks.length) / seconds,
    fps: draws.length / seconds,
    chunkMs: median(chunks.map(x => x.tEnd - x.tStart)),
    drawMs: median(draws.map(x => x.tEnd - x.tStart)),
    rafGapP95: quantile(gaps, 0.95),
    rafGapMax: Math.max(...gaps),
    first10Sps: (2 * within(r.chunks, r.tBegin, matchedEnd).length) / (MATCHED_MS / 1000),
    first10ChunkMs: median(within(r.chunks, r.tBegin, matchedEnd).map(x => x.tEnd - x.tStart)),
    first10DrawMs: median(within(r.draws, r.tBegin, matchedEnd).map(x => x.tEnd - x.tStart)),
  }
}

/** Per-edit E6 samples. Shared by the per-run metrics and the figure export. */
function e6Samples(r) {
  const edits = r.edits
  const t0 = edits[0].t0
  const t1 = edits.at(-1).t0
  const seconds = (t1 - t0) / 1000
  const chunks = within(r.chunks, t0, t1)
  const draws = r.draws.slice().sort((a, b) => a.tEnd - b.tEnd)
  // Thesis metrics are timed from the arrival of the OLDEST raw event merged into each dispatched
  // event (`firstT0`, from getCoalescedEvents()). Under load Chrome merges raw moves and the
  // dispatched event's timeStamp is the newest one, so timing from it (the original v4 definition,
  // kept as dispatch*) under-reports the wait. Adopted 2026-11-18; the thesis, section 3.1, explains why.
  const latency = []
  const dispatchLatency = []
  let censored = 0
  let d = 0
  for (const edit of edits) {
    while (d < draws.length && (draws[d].drawnSeq < edit.seq || draws[d].tEnd < edit.t0)) d += 1
    if (d === draws.length) { censored += 1; continue }
    latency.push(draws[d].tEnd - edit.firstT0)
    dispatchLatency.push(draws[d].tEnd - edit.t0)
  }
  // Handler start − earliest merged arrival (t0 + handlerDelay is the handler start, epoch ms).
  const delays = edits.map(e => e.t0 + e.handlerDelay - e.firstT0)
  const dispatchDelays = edits.map(e => e.handlerDelay)
  return { edits, seconds, chunks, draws, t0, t1, latency, dispatchLatency, delays, dispatchDelays, censored }
}

function e6Metrics(r) {
  const { edits, seconds, chunks, draws, t0, t1, latency, dispatchLatency, delays, dispatchDelays, censored } = e6Samples(r)
  return {
    sps: (2 * chunks.length) / seconds,
    fps: within(draws, t0, t1).length / seconds,
    dispatched: edits.length,
    raw: edits.reduce((sum, e) => sum + e.coalesced, 0),
    handlerP50: median(delays),
    handlerP95: quantile(delays, 0.95),
    handlerMax: Math.max(...delays),
    dispatchHandlerP50: median(dispatchDelays),
    dispatchHandlerP95: quantile(dispatchDelays, 0.95),
    dispatchHandlerMax: Math.max(...dispatchDelays),
    chunkMs: median(chunks.map(x => x.tEnd - x.tStart)),
    drawMs: median(within(draws, t0, t1).map(x => x.tEnd - x.tStart)),
    latencyP50: median(latency),
    latencyP95: quantile(latency, 0.95),
    latencyMax: Math.max(...latency),
    dispatchLatencyP50: median(dispatchLatency),
    dispatchLatencyP95: quantile(dispatchLatency, 0.95),
    censored,
  }
}

function aggregate(runs, metricsOf) {
  const groups = new Map()
  for (const run of runs) {
    const key = `${run.n}|${run.arch}`
    if (!groups.has(key)) groups.set(key, { n: run.n, arch: run.arch, valid: [], invalid: 0 })
    const g = groups.get(key)
    if (run.valid) g.valid.push(metricsOf(run.result))
    else g.invalid += 1
  }
  const out = []
  for (const g of groups.values()) {
    const keys = Object.keys(g.valid[0] ?? {})
    const stat = Object.fromEntries(keys.map(k => {
      const xs = g.valid.map(m => m[k])
      return [k, { median: median(xs), min: Math.min(...xs), max: Math.max(...xs) }]
    }))
    out.push({ n: g.n, arch: g.arch, reps: g.valid.length, invalid: g.invalid, stat, perRun: g.valid })
  }
  return out.sort((a, b) => a.n - b.n || ARCHS.indexOf(a.arch) - ARCHS.indexOf(b.arch))
}

// ---------- pointer-dispatch probe ----------
function probeMetrics(run) {
  const moves = run.events.filter(e => e.type === 'pointermove')
  const downs = run.events.filter(e => e.type === 'pointerdown')
  const moveDelay = moves.map(e => e.handlerStart - e.timeStamp)
  const downDelay = downs.map(e => e.handlerStart - e.timeStamp)
  const out = {
    moves: moves.length,
    movesSent: run.moveSend.sent - 2,
    coalescedMean: moves.length ? mean(moves.map(e => e.coalesced)) : NaN,
    moveP10: quantile(moveDelay, 0.1), moveP50: median(moveDelay), moveP90: quantile(moveDelay, 0.9), moveMax: Math.max(...moveDelay),
    downP50: downs.length ? median(downDelay) : NaN, downMax: downs.length ? Math.max(...downDelay) : NaN,
  }
  if (run.raf.length > 10) {
    // With a main-thread rAF loop we know the frame grid: is a move dispatched in the first
    // rendering step after it arrives (just before that frame's rAF callbacks)?
    const nextAfter = (xs, t) => xs.find(x => x >= t)
    const aligned = moves.map(e => {
      const nextCallback = nextAfter(run.raf, e.handlerStart)
      const nextFrame = nextAfter(run.rafTs, e.timeStamp)
      return { beforeCallback: nextCallback === undefined ? NaN : nextCallback - e.handlerStart,
        waitToFrame: nextFrame === undefined ? NaN : nextFrame - e.timeStamp, delay: e.handlerStart - e.timeStamp }
    }).filter(a => Number.isFinite(a.beforeCallback) && Number.isFinite(a.waitToFrame))
    out.shareRightBeforeRaf = aligned.filter(a => a.beforeCallback < 3).length / aligned.length
    out.medianAbsDelayMinusWaitToFrame = median(aligned.map(a => Math.abs(a.delay - a.waitToFrame)))
  }
  return out
}

// ---------- formatting ----------
const f = (x, d = 1) => (Number.isFinite(x) ? x.toFixed(d) : '—')
const range = (s, d = 1) => `${f(s.median, d)} [${f(s.min, d)}–${f(s.max, d)}]`
const label = { 'main-direct': 'Main-Direct', 'w-transfer': 'W-Transfer', 'w-offscreen': 'W-Offscreen' }
const md = [`# Architecture runs — ${dir}`, '', `Cost model: \`${calibrationPath}\` (fits a + b·N²). Medians over valid repetitions, [min–max] across repetitions.`, '']
const summary = { dir, calibration: calibrationPath }

function header(data) {
  const m = data.metadata
  return `Chrome ${m.browserVersion}, ${m.cpu}, git ${m.git.revision.slice(0, 7)}${m.git.dirty ? ' (dirty)' : ''}, started ${m.startedAt}; ${data.config.reps} reps, window ${data.config.windowMs / 1000} s.`
}

if (existsSync(join(dir, 'e4.json'))) {
  const data = JSON.parse(readFileSync(join(dir, 'e4.json'), 'utf8'))
  const rows = aggregate(data.runs, e4Metrics)
  summary.e4 = rows.map(r => ({ ...r, prediction: predict(r.n) }))
  md.push('## E4 — playback', '', header(data), '')
  md.push('| N | Architecture | predicted demand | predicted SPS | measured SPS | error | draws/s | chunk ms (pred.) | draw ms (pred.) | main rAF gap p95 / max (ms) | reps |')
  md.push('|---|---|---|---|---|---|---|---|---|---|---|')
  for (const r of rows) {
    const p = predict(r.n)
    const err = 100 * (r.stat.sps.median - p.sps[r.arch]) / p.sps[r.arch]
    md.push(`| ${r.n}² | ${label[r.arch]} | ${f(p.demandPct[r.arch], 0)}% | ${f(p.sps[r.arch])} | ${range(r.stat.sps)} | ${err >= 0 ? '+' : ''}${f(err)}% | ${range(r.stat.fps)} | ${f(r.stat.chunkMs.median, 2)} (${f(p.chunkMs[r.arch], 2)}) | ${f(r.stat.drawMs.median, 2)} (${f(p.drawMs[r.arch], 2)}) | ${f(r.stat.rafGapP95.median)} / ${f(r.stat.rafGapMax.median)} | ${r.reps}${r.invalid ? ` (+${r.invalid} invalid)` : ''} |`)
  }
  md.push('', 'W-Transfer/Main-Direct SPS ratio (medians):')
  for (const n of [...new Set(rows.map(r => r.n))]) {
    const get = a => rows.find(r => r.n === n && r.arch === a)?.stat.sps.median
    md.push(`- ${n}²: ${f(get('w-transfer') / get('main-direct'), 3)}× (W-Offscreen/Main-Direct ${f(get('w-offscreen') / get('main-direct'), 3)}×)`)
  }
  md.push('')
}

if (existsSync(join(dir, 'e6.json'))) {
  const data = JSON.parse(readFileSync(join(dir, 'e6.json'), 'utf8'))
  const rows = aggregate(data.runs, e6Metrics)
  summary.e6 = rows.map(r => ({ ...r, prediction: predict(r.n) }))
  md.push('## E6 — continuous brush stroke', '', header(data), '')
  md.push('| N | Architecture | SPS | draws/s | chunk / draw ms | dispatched / raw events | UI handler delay p50 / p95 / max (ms) | predicted max main task (ms) | stroke→draw p50 / p95 / max (ms) | v4-original handler delay p50 / p95 / max (ms) | v4-original stroke→draw p50 / p95 (ms) | reps |')
  md.push('|---|---|---|---|---|---|---|---|---|---|---|---|')
  for (const r of rows) {
    const p = predict(r.n)
    const s = r.stat
    md.push(`| ${r.n}² | ${label[r.arch]} | ${range(s.sps)} | ${f(s.fps.median)} | ${f(s.chunkMs.median, 1)} / ${f(s.drawMs.median, 1)} | ${f(s.dispatched.median, 0)} / ${f(s.raw.median, 0)} | ${f(s.handlerP50.median)} / ${f(s.handlerP95.median)} / ${f(s.handlerMax.median)} | ${f(p.maxMainTaskMs[r.arch])} | ${f(s.latencyP50.median)} / ${f(s.latencyP95.median)} / ${f(s.latencyMax.median)} | ${f(s.dispatchHandlerP50.median)} / ${f(s.dispatchHandlerP95.median)} / ${f(s.dispatchHandlerMax.median)} | ${f(s.dispatchLatencyP50.median)} / ${f(s.dispatchLatencyP95.median)} | ${r.reps}${r.invalid ? ` (+${r.invalid} invalid)` : ''} |`)
  }
  md.push('', 'Both E6 timings start at the arrival of the **oldest raw event** merged into each dispatched event (from `getCoalescedEvents()`). UI handler delay = handler start − that arrival; stroke→draw = completion of the first draw whose state includes the edit − that arrival, timed on the drawing thread. Under load Chrome merges several raw moves into one dispatched `pointermove`, whose `event.timeStamp` is the newest merged arrival, so the original v4 definition (timed from `event.timeStamp`, last two columns) under-reports the wait the input actually experienced. Cells are medians over reps of the per-run statistic. Censored edits (no later draw in the window): ' + rows.map(r => r.perRun.reduce((a, m) => a + m.censored, 0)).reduce((a, b) => a + b, 0) + '.', '')
  if (summary.e4) {
    md.push('### Painting vs. the first 10 s of playback', '',
      'E4 restricted to its first 10 s: the same length as the stroke, from the same start state. Medians over reps.', '',
      '| N | Architecture | SPS: E4 first 10 s / E6 (change) | chunk ms: E4 first 10 s / E6 | draw ms: E4 first 10 s / E6 (change) |',
      '|---|---|---|---|---|')
    for (const r of rows) {
      const e4 = summary.e4.find(x => x.n === r.n && x.arch === r.arch)?.stat
      if (!e4) continue
      const s = r.stat
      const pct = (a, b) => `${b >= a ? '+' : ''}${f(100 * (b - a) / a)}%`
      md.push(`| ${r.n}² | ${label[r.arch]} | ${f(e4.first10Sps.median)} / ${f(s.sps.median)} (${pct(e4.first10Sps.median, s.sps.median)}) | ${f(e4.first10ChunkMs.median, 2)} / ${f(s.chunkMs.median, 2)} | ${f(e4.first10DrawMs.median, 1)} / ${f(s.drawMs.median, 1)} (${pct(e4.first10DrawMs.median, s.drawMs.median)}) |`)
    }
    md.push('')
  }
}

if (existsSync(join(dir, 'coalesce.json'))) {
  const data = JSON.parse(readFileSync(join(dir, 'coalesce.json'), 'utf8'))
  const byMode = new Map()
  for (const run of data.runs) {
    if (!byMode.has(run.mode)) byMode.set(run.mode, [])
    byMode.get(run.mode).push(probeMetrics(run))
  }
  summary.coalesce = Object.fromEntries(byMode)
  const frame = (() => {
    const run = data.runs.find(r => r.mode === 'raf')
    return run ? median(diffs(run.rafTs)) : NaN
  })()
  summary.frameIntervalMs = frame
  md.push('## Pointer-dispatch probe', '', `Chrome ${data.metadata.browserVersion}; display frame interval ${f(frame, 2)} ms (median rAF interval); ${data.config.reps} passes per mode. Scheduled passes: 300 moves with random 20–45 ms gaps (random frame phase) and 30 clicks, sent without waiting for acks. \`+awaited\` passes: 300 Playwright \`mouse.move\` calls, each awaited, then a 16 ms sleep (the pattern of the first smoke check). Values are medians across passes.`, '')
  md.push('| main-thread condition | moves dispatched / sent | coalesced per move | move delay p10 / p50 / p90 / max (ms) | click delay p50 / max (ms) | moves right before a rAF callback | median abs(delay − wait to next frame) (ms) |')
  md.push('|---|---|---|---|---|---|---|')
  for (const [mode, ms] of byMode) {
    const m = k => median(ms.map(x => x[k]))
    md.push(`| ${mode} | ${f(m('moves'), 0)} / ${f(m('movesSent'), 0)} | ${f(m('coalescedMean'), 2)} | ${f(m('moveP10'))} / ${f(m('moveP50'))} / ${f(m('moveP90'))} / ${f(m('moveMax'))} | ${f(m('downP50'))} / ${f(m('downMax'))} | ${ms[0].shareRightBeforeRaf === undefined ? '—' : f(100 * m('shareRightBeforeRaf'), 0) + '%'} | ${ms[0].medianAbsDelayMinusWaitToFrame === undefined ? '—' : f(m('medianAbsDelayMinusWaitToFrame'), 2)} |`)
  }
  md.push('')
}

// ---------- figure data (read by scripts/figures/make_figures.py) ----------
// Everything the thesis figures plot, so the Python side only draws: model curves from the same
// predict() as the tables, E4 per-run values, and E6 per-edit distributions pooled over reps.
{
  const figure = { source: { dir, calibration: calibrationPath }, frameMs: summary.frameIntervalMs ?? null, targetSps: TARGET_SPS }
  const model = calibration.model
  const curve = []
  for (let n = 512; n <= 2048; n += 8) {
    const p = predict(n)
    curve.push({ n, sps: p.sps, demandPct: {
      'main-direct/main': p.demandPct['main-direct'],
      'w-transfer/worker': p.demandPct['w-transfer'],
      'w-transfer/main': 6 * p.rMain, // 60 draws/s × r_main ms, in % of one thread
      'w-offscreen/worker': p.demandPct['w-offscreen'],
    } })
  }
  // Demand (ms of work per second) = Σ weight·(a + b·N²/1e6); 100% when it reaches 1000 ms.
  const crossing = terms => {
    const a = terms.reduce((sum, [t, w]) => sum + w * model[t].a, 0)
    const b = terms.reduce((sum, [t, w]) => sum + w * model[t].bPerMegacell, 0)
    return Math.sqrt(((1000 - a) / b) * 1e6)
  }
  const crossoverN = {
    'main-direct/main': crossing([['c', 120], ['s', 60], ['rMain', 60]]),
    'w-transfer/worker': crossing([['c', 120], ['s', 60], ['p', 60]]),
    'w-transfer/main': crossing([['rMain', 60]]),
    'w-offscreen/worker': crossing([['c', 120], ['s', 60], ['rWorker', 60]]),
  }
  const budgetN = 1120
  const b = predict(budgetN)
  const chunk = [['step', b.c], ['step', b.c], ['summary', b.s]]
  figure.model = {
    fits: Object.fromEntries(['c', 's', 'p', 'rMain', 'rWorker'].map(t => [t, model[t]])),
    curve, crossoverN,
    budget: { n: budgetN, periodMs: 2000 / TARGET_SPS, rows: [
      { arch: 'main-direct', thread: 'main', segments: [...chunk, ['draw', b.rMain]] },
      { arch: 'w-transfer', thread: 'worker', segments: [...chunk, ['copy', b.p]] },
      { arch: 'w-transfer', thread: 'main', segments: [['draw', b.rMain]] },
      { arch: 'w-offscreen', thread: 'worker', segments: [...chunk, ['draw', b.rWorker]] },
      { arch: 'w-offscreen', thread: 'main', segments: [] },
    ] },
  }
  if (summary.e4) {
    figure.e4 = summary.e4.map(r => ({ n: r.n, arch: r.arch, predictedSps: r.prediction.sps[r.arch],
      sps: r.perRun.map(m => m.sps), rafGapP95: r.perRun.map(m => m.rafGapP95), fps: r.perRun.map(m => m.fps) }))
  }
  if (existsSync(join(dir, 'e6.json'))) {
    const data = JSON.parse(readFileSync(join(dir, 'e6.json'), 'utf8'))
    const groups = new Map()
    for (const run of data.runs.filter(x => x.valid)) {
      const key = `${run.n}|${run.arch}`
      if (!groups.has(key)) groups.set(key, { n: run.n, arch: run.arch, delays: [], latency: [], dispatched: [], raw: [], handlerRunMax: [], latencyRunMax: [] })
      const g = groups.get(key)
      const smp = e6Samples(run.result)
      g.delays.push(...smp.delays)
      g.latency.push(...smp.latency)
      g.dispatched.push(smp.edits.length)
      g.raw.push(smp.edits.reduce((sum, e) => sum + e.coalesced, 0))
      g.handlerRunMax.push(Math.max(...smp.delays))
      g.latencyRunMax.push(Math.max(...smp.latency))
    }
    const dist = xs => ({ count: xs.length, p5: quantile(xs, 0.05), p25: quantile(xs, 0.25), p50: median(xs),
      p75: quantile(xs, 0.75), p95: quantile(xs, 0.95), max: Math.max(...xs) })
    figure.e6 = [...groups.values()]
      .sort((x, y) => x.n - y.n || ARCHS.indexOf(x.arch) - ARCHS.indexOf(y.arch))
      .map(g => {
        const p = predict(g.n)
        return { n: g.n, arch: g.arch, boundMs: p.maxMainTaskMs[g.arch],
          // Main-Direct's longest main-thread stretch if the move cannot run between chunk and draw.
          noYieldBoundMs: g.arch === 'main-direct' ? 2 * p.c + p.s + p.rMain : null,
          handler: { ...dist(g.delays), runMax: g.handlerRunMax }, strokeToDraw: { ...dist(g.latency), runMax: g.latencyRunMax },
          dispatched: g.dispatched, raw: g.raw }
      })
    // One recorded event drawn as a timeline (Fig. 6): Main-Direct at 1120², the run whose longest
    // handler wait is the median of the run maxima, and that run's longest-waiting event. Times are
    // in ms from the arrival of the event's oldest merged sample.
    const example = { n: 1120, arch: 'main-direct' }
    const ranked = data.runs.filter(x => x.valid && x.n === example.n && x.arch === example.arch)
      .map(run => {
        const smp = e6Samples(run.result)
        const i = smp.delays.indexOf(Math.max(...smp.delays))
        return { run, smp, i, max: smp.delays[i] }
      })
      .sort((x, y) => x.max - y.max)
    if (ranked.length) {
      const { run, smp, i } = ranked[Math.floor(ranked.length / 2)]
      const e = smp.edits[i]
      const base = e.firstT0
      const draw = smp.draws.find(dr => dr.drawnSeq >= e.seq && dr.tEnd >= e.t0)
      const lo = base - 15
      const hi = draw.tEnd + 5
      const span = xs => xs.filter(x => x.tEnd >= lo && x.tStart <= hi)
        .map(x => ({ chunk: x.chunk, start: x.tStart - base, end: x.tEnd - base }))
      figure.e6Example = { ...example, rep: run.rep, seq: e.seq, coalesced: e.coalesced,
        newestMs: e.t0 - base, handlerMs: e.t0 + e.handlerDelay - base, drawEndMs: draw.tEnd - base, drawChunk: draw.chunk,
        chunks: span(run.result.chunks), draws: span(run.result.draws) }
    }
  }
  writeFileSync(join(dir, 'figure-data.json'), JSON.stringify(figure, null, 1))
}

writeFileSync(join(dir, 'arch-summary.md'), md.join('\n'))
writeFileSync(join(dir, 'arch-summary.json'), JSON.stringify(summary, null, 1))
console.log(md.join('\n'))
