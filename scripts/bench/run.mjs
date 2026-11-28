#!/usr/bin/env node
// Portable benchmark runner: production build + `vite preview` + headed stock Chrome via Playwright.
//
//   node scripts/bench/run.mjs micro [--sizes=512,1024] [--rounds=5] [--draws=12] [--label=m3max] [--no-build]
//   node scripts/bench/run.mjs input-clock [--label=m3max] [--no-build]
//   node scripts/bench/run.mjs e4|e6 [--grids=768,1024,1120,2048] [--archs=..] [--reps=5] [--window=20|10] [--label=..]
//   node scripts/bench/run.mjs coalesce [--modes=..] [--reps=2] [--label=..]
//
// Results go to results/bench-<date>-<label>/<kind>.json together with machine/browser metadata.
// The browser window must stay visible and in the foreground; the runner polls visibility and
// focus and marks the run invalid if either is lost.
import { spawn, execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { chromium } from 'playwright-core'
import { runArchExperiment, runCoalesceProbe } from './arch-runs.mjs'

const args = Object.fromEntries(process.argv.slice(3).map(a => {
  const [k, v] = a.replace(/^--/, '').split('=')
  return [k, v ?? true]
}))
const kind = process.argv[2]
if (!['micro', 'input-clock', 'e4', 'e6', 'coalesce'].includes(kind)) {
  console.error('usage: run.mjs <micro|input-clock|e4|e6|coalesce> [options] [--label=..] [--no-build]')
  process.exit(2)
}
const port = Number(args.port ?? 4317)
const label = String(args.label ?? os.cpus()[0].model.replace(/[^A-Za-z0-9]+/g, '-').toLowerCase())
const date = new Date().toISOString().slice(0, 10)
const outDir = String(args.out ?? join('results', `bench-${date}-${label}`))

function git(...a) { return execFileSync('git', a, { encoding: 'utf8' }).trim() }

if (!args['no-build']) {
  console.log('building…')
  execFileSync('npx', ['vite', 'build', '--logLevel', 'warn'], { stdio: 'inherit' })
}

const server = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort'], { stdio: ['ignore', 'pipe', 'inherit'] })
await new Promise((resolve, reject) => {
  server.stdout.on('data', d => { if (String(d).includes(String(port))) resolve() })
  server.on('exit', code => reject(new Error('vite preview exited with ' + code)))
  setTimeout(() => reject(new Error('vite preview did not start')), 20000)
})

const browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--window-size=1100,900', '--window-position=40,40'] })
const context = await browser.newContext({ viewport: { width: 1060, height: 820 } })
const page = await context.newPage()
const metadata = {
  kind, label, startedAt: new Date().toISOString(),
  browserVersion: browser.version(),
  playwright: JSON.parse(execFileSync('node', ['-p', 'JSON.stringify(require("playwright-core/package.json").version)'], { encoding: 'utf8' })),
  node: process.version, platform: `${os.platform()} ${os.release()} ${os.arch()}`,
  cpu: os.cpus()[0].model, cores: os.cpus().length, memoryGiB: Math.round(os.totalmem() / 2 ** 30),
  git: { revision: git('rev-parse', 'HEAD'), branch: git('rev-parse', '--abbrev-ref', 'HEAD'), dirty: git('status', '--porcelain', '--', '.', ':(exclude)results').length > 0 },
  headless: false,
  automationDefaultArgs: 'Playwright defaults (e.g. --disable-background-timer-throttling, --disable-backgrounding-occluded-windows)',
}
let invalid = []
let exitCode = 0
try {
  if (kind === 'e4' || kind === 'e6') {
    const runs = await runArchExperiment(kind, { page, context, port, args, metadata, outDir })
    const bad = runs.filter(r => !r.valid)
    if (bad.length) invalid.push(`${bad.length} run(s) still invalid after retries`)
    console.log('saved', join(outDir, `${kind}.json`))
  } else if (kind === 'coalesce') {
    const runs = await runCoalesceProbe({ page, context, port, args, metadata, outDir })
    const bad = runs.filter(r => r.visible !== 'visible' || !r.focus)
    if (bad.length) invalid.push(`${bad.length} probe run(s) lost visibility or focus`)
    console.log('saved', join(outDir, 'coalesce.json'))
  } else if (kind === 'micro') {
    const q = new URLSearchParams({ bench: 'micro' })
    for (const key of ['sizes', 'rounds', 'draws']) if (args[key]) q.set(key, String(args[key]))
    await page.goto(`http://localhost:${port}/?${q}`)
    await page.bringToFront()
    await page.waitForFunction(() => window.__bench !== undefined, null, { timeout: 30000 })
    let last = ''
    for (;;) {
      const s = await page.evaluate(() => ({ ...window.__bench, result: undefined, visible: document.visibilityState, focus: document.hasFocus() }))
      if (s.visible !== 'visible') invalid.push(`hidden at ${new Date().toISOString()} (${s.progress})`)
      if (!s.focus) invalid.push(`unfocused at ${new Date().toISOString()} (${s.progress})`)
      if (s.progress !== last) { console.log(s.progress); last = s.progress }
      if (s.status !== 'running') break
      await sleep(1000)
    }
    const status = await page.evaluate(() => window.__bench)
    if (status.status !== 'done') throw new Error(status.error)
    if (status.result.visibilityChanges) invalid.push(`visibilitychange x${status.result.visibilityChanges}`)
    save('micro', { metadata, valid: invalid.length === 0, invalid, result: status.result })
  } else {
    await page.goto(`http://localhost:${port}/?bench=input-clock`)
    await page.bringToFront()
    await page.waitForFunction(() => window.__probe !== undefined, null, { timeout: 30000 })
    const box = await page.locator('#target').boundingBox()
    const cx = box.x + box.width / 2
    const cy = box.y + box.height / 2
    const trials = []
    for (const action of ['click', 'move']) {
      for (let i = 0; i < 6; i += 1) {
        if (action === 'move') await page.mouse.move(cx - 60, cy - 60)
        await sleep(100)
        await page.evaluate(() => window.__probe.reset())
        // Block 200 ms; dispatch the input ~50 ms into the block.
        const armed = Date.now()
        await page.evaluate(() => window.__probe.arm(200))
        await sleep(50)
        const dispatchedAfterArmMs = Date.now() - armed
        if (action === 'click') await page.mouse.click(cx, cy)
        else await page.mouse.move(cx + 20, cy + 20, { steps: 1 })
        await sleep(300)
        const probe = await page.evaluate(() => ({ blocks: window.__probe.blocks, seen: window.__probe.seen, entries: window.__probe.entries }))
        trials.push({ action, dispatchedAfterArmMs, ...probe })
      }
    }
    const rows = trials.map(t => {
      const block = t.blocks[0]
      const first = t.seen.find(s => s.type === (t.action === 'click' ? 'pointerdown' : 'pointermove'))
      const entry = t.entries.find(e => e.name === (t.action === 'click' ? 'pointerdown' : 'pointermove'))
      return { action: t.action, blockMs: block && block.end - block.start,
        timeStampMinusBlockStart: first && block && first.timeStamp - block.start,
        handlerStartMinusBlockEnd: first && block && first.handlerStart - block.end,
        queueDelay: first && first.handlerStart - first.timeStamp,
        eventTimingStartMinusBlockStart: entry && block && entry.startTime - block.start,
        eventTimingProcessingDelay: entry && entry.processingStart - entry.startTime }
    })
    console.table(rows)
    save('input-clock', { metadata, trials, rows })
  }
} catch (error) {
  console.error(error)
  exitCode = 1
} finally {
  await browser.close()
  server.kill()
}
if (invalid.length) { console.warn('RUN INVALID:', invalid); exitCode = exitCode || 3 }
process.exit(exitCode)

function save(name, data) {
  mkdirSync(outDir, { recursive: true })
  const file = join(outDir, `${name}.json`)
  writeFileSync(file, JSON.stringify(data, null, 1))
  console.log('saved', file)
}
