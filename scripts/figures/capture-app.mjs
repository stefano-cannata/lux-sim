#!/usr/bin/env node
// Capture for thesis Fig. 1: the full interactive app (top bar, canvas, inspector, quorum chart)
// while a brush stroke is being absorbed by the simulation.
//
// Scene: preset S1 at 512², Paint tab open, playing at the top speed tier. After quorum sensing has
// switched on, a spiral of biomass B is painted with a 10-cell brush, starting next to the colony
// and running outward (clockwise on screen), as one drag. Paint near the colony switches on almost at once; paint
// farther out switches on later, so frames are saved at several delays and the figure uses one
// where the stroke is partly lit.
//
//   node scripts/figures/capture-app.mjs [--url=http://127.0.0.1:5173/] [--out=results/app-capture-<date>]
//
// Needs a running dev server (npx vite). Writes app-full-<delay>ms.png (2x pixel density) and
// app-full.json (readouts at each frame) into --out. The thesis figure uses results/app-capture-2026-11-18.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { chromium } from 'playwright-core'

const args = Object.fromEntries(process.argv.slice(2).map(a => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true] }))
const url = String(args.url ?? 'http://127.0.0.1:5173/')
const outDir = String(args.out ?? `results/app-capture-${new Date().toISOString().slice(0, 10)}`)
const GRID = '512'
const BRUSH_RADIUS = 10
const RUN_BEFORE_STROKE_MS = 6000 // quorum switches on at ~65 tu, i.e. ~3 s at 24 tu/s
const STROKE_MS = 2500
const STROKE_TURNS = 0.8
const SPIRAL_FROM = 0.2 // radius as a fraction of the canvas side; the S1 colony radius is 0.16
const SPIRAL_TO = 0.45
const DELAYS_MS = [150, 1000, 2500, 4500, 7000, 10000]

mkdirSync(outDir, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--window-position=40,40'] })
try {
  const page = await (await browser.newContext({ viewport: { width: 1600, height: 1160 }, deviceScaleFactor: 2 })).newPage()
  await page.goto(url)
  await page.waitForSelector('#play')
  await page.bringToFront()
  await page.click('[data-inspector-tab=engine]')
  await page.selectOption('#grid-size', GRID)
  await page.selectOption('#preset', 'S1')
  await page.click('[data-inspector-tab=paint]')
  await page.selectOption('#brush-layer', 'B')
  await page.selectOption('#brush-mode', 'paint')
  const setRange = (selector, value) => page.evaluate(([s, v]) => {
    const el = document.querySelector(s)
    el.value = v === 'max' ? el.max : String(v)
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
  }, [selector, value])
  await setRange('#brush-radius', BRUSH_RADIUS)
  await setRange('#param-speed', 'max')
  await sleep(800)
  await page.click('#play')
  await sleep(RUN_BEFORE_STROKE_MS)

  const box = await page.locator('.canvas-wrap canvas').boundingBox()
  const cx = box.x + box.width / 2
  const cy = box.y + box.height / 2
  const at = f => {
    const r = (SPIRAL_FROM + (SPIRAL_TO - SPIRAL_FROM) * f) * box.width
    return [cx + r * Math.cos(2 * Math.PI * STROKE_TURNS * f), cy + r * Math.sin(2 * Math.PI * STROKE_TURNS * f)]
  }
  // One drag along the spiral at about 60 pointer moves per second.
  const moves = Math.round((STROKE_MS / 1000) * 60)
  await page.mouse.move(...at(0))
  await page.mouse.down()
  for (let i = 1; i <= moves; i += 1) {
    await page.mouse.move(...at(i / moves))
    await sleep(STROKE_MS / moves)
  }
  await page.mouse.up()
  await page.mouse.move(box.x + box.width + 120, box.y + 40) // park the pointer off the canvas

  const readouts = () => page.evaluate(() => document.querySelector('.mission-readouts')?.innerText.replace(/\s+/g, ' '))
  const frames = []
  let elapsed = 0
  for (const delay of DELAYS_MS) {
    await sleep(delay - elapsed)
    elapsed = delay
    const file = `app-full-${delay}ms.png`
    await page.screenshot({ path: join(outDir, file) })
    frames.push({ delayMs: delay, file, readouts: await readouts() })
  }
  const info = { url, grid: Number(GRID), preset: 'S1', brushLayer: 'B', brushRadius: BRUSH_RADIUS, strokeTurns: STROKE_TURNS,
    spiralRadiusOfCanvas: [SPIRAL_FROM, SPIRAL_TO], stroke: 'one drag, ~60 moves/s', engine: 'K1 + R1', strokeMs: STROKE_MS, runBeforeStrokeMs: RUN_BEFORE_STROKE_MS, viewport: '1600x1160 @2x',
    userAgent: await page.evaluate(() => navigator.userAgent), capturedAt: new Date().toISOString(), frames }
  writeFileSync(join(outDir, 'app-full.json'), JSON.stringify(info, null, 1))
  console.log(JSON.stringify(frames, null, 1))
} finally {
  await browser.close()
}
