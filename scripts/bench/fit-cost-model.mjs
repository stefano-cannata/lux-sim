#!/usr/bin/env node
// Fit the linear cost model c, s, p, r_main, r_worker (each a + b*N^2) from a micro.json run,
// predict per-thread demand for the three architectures and apply the N_mid selection rule.
//
//   node scripts/bench/fit-cost-model.mjs results/bench-<date>-<label>/micro.json [--bins=4096]
//
// Writes calibration.json and calibration.md next to the input file.
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const file = process.argv[2]
if (!file) { console.error('usage: fit-cost-model.mjs <micro.json> [--bins=4096]'); process.exit(2) }
const binsArg = process.argv.find(a => a.startsWith('--bins='))
const { metadata, valid, invalid, result } = JSON.parse(readFileSync(file, 'utf8'))

const R_SIM = 120
const R_DRAW = 60
const median = v => { const s = [...v].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 }
const q = (v, p) => { const s = [...v].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))] }
const fmt = (x, d = 2) => Number.isFinite(x) ? x.toFixed(d) : '—'

// Pick the R1 table size: the faster main-thread median at the largest size (both pass the accuracy test).
const largest = result.sizes.at(-1)
const bins = binsArg ? binsArg.split('=')[1]
  : (median(largest.renderMain.R1_1024) <= median(largest.renderMain.R1_4096) ? '1024' : '4096')
const r1 = `R1_${bins}`

const rows = result.sizes.map(s => {
  const k = id => ({ early: median(s.kernels[id].early), late: median(s.kernels[id].late) })
  const K0 = k('K0'); const K0n = k('K0_noPow'); const K1 = k('K1')
  return {
    N: s.size, cells: s.size * s.size,
    K0, K0_noPow: K0n, K1,
    drift: { K0: K0.late / K0.early - 1, K0_noPow: K0n.late / K0n.early - 1, K1: K1.late / K1.early - 1 },
    speedupK1: { early: K0.early / K1.early, late: K0.late / K1.late },
    c: (K1.early + K1.late) / 2,
    s: median(s.summary), p: median(s.pooledCopy), pDraft: median(s.draftCopy),
    rMain: Object.fromEntries(Object.entries(s.renderMain).map(([k2, v]) => [k2, median(v)])),
    rMainP95: Object.fromEntries(Object.entries(s.renderMain).map(([k2, v]) => [k2, q(v, 0.95)])),
    rWorker: Object.fromEntries(Object.entries(s.renderWorker).map(([k2, v]) => [k2, median(v)])),
    roundTrip: Object.fromEntries(Object.entries(s.workerRoundTrip).map(([k2, v]) => [k2, median(v)])),
    mainSplit: s.renderMainSplit && Object.fromEntries(Object.entries(s.renderMainSplit).map(([k2, v]) => [k2, { setup: median(v.setup), fill: median(v.fill), put: median(v.put) }])),
    workerSplit: s.renderWorkerSplit && Object.fromEntries(Object.entries(s.renderWorkerSplit).map(([k2, v]) => [k2, { fill: median(v.fill), put: median(v.put) }])),
  }
})

function fit(xs, ys) {
  const n = xs.length
  const mx = xs.reduce((a, b) => a + b, 0) / n
  const my = ys.reduce((a, b) => a + b, 0) / n
  let sxy = 0; let sxx = 0; let syy = 0
  for (let i = 0; i < n; i += 1) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2 }
  const b = sxy / sxx
  const a = my - b * mx
  const ssr = xs.reduce((acc, x, i) => acc + (ys[i] - (a + b * x)) ** 2, 0)
  const maxRel = Math.max(...xs.map((x, i) => Math.abs((a + b * x) / ys[i] - 1)))
  return { a, b, r2: 1 - ssr / syy, maxRelResidual: maxRel, at: N => a + b * N * N }
}
const cells = rows.map(r => r.cells)
const model = {
  c: fit(cells, rows.map(r => r.c)),
  s: fit(cells, rows.map(r => r.s)),
  p: fit(cells, rows.map(r => r.p)),
  rMain: fit(cells, rows.map(r => r.rMain[r1])),
  rWorker: fit(cells, rows.map(r => r.rWorker[r1])),
}
const demand = (N, m) => {
  const c = m.c(N); const s = m.s(N); const p = m.p(N); const rm = m.rMain(N); const rw = m.rWorker(N)
  return {
    main: R_SIM * c + R_DRAW * (s + rm),
    transWorker: R_SIM * c + R_DRAW * (s + p), transMain: R_DRAW * rm,
    offWorker: R_SIM * c + R_DRAW * (s + rw),
  }
}
const fitted = { c: model.c.at, s: model.s.at, p: model.p.at, rMain: model.rMain.at, rWorker: model.rWorker.at }
const measuredAt = N => { const r = rows.find(x => x.N === N); return r && { c: () => r.c, s: () => r.s, p: () => r.p, rMain: () => r.rMain[r1], rWorker: () => r.rWorker[r1] } }

// Crossovers (fitted model) and N_mid selection on multiples of 16.
const grid = []
for (let N = 256; N <= 4096; N += 16) grid.push({ N, ...demand(N, fitted) })
const firstAbove = (key, level) => grid.find(g => g[key] >= level)?.N ?? null
const primary = grid.filter(g => g.main >= 1100 && g.transWorker <= 900)
const ratioAt = N => { const d = demand(N, fitted); return d.main / d.transWorker }
let selection
const equalMargin = grid.reduce((best, g) => Math.abs(g.main + g.transWorker - 2000) < Math.abs(best.main + best.transWorker - 2000) ? g : best)
if (primary.length) {
  // Within the feasible band, take the grid closest to equal margins (both inequalities hold).
  const pick = primary.reduce((best, g) => Math.abs(g.main + g.transWorker - 2000) < Math.abs(best.main + best.transWorker - 2000) ? g : best)
  selection = { rule: 'primary', feasibleRange: [primary[0].N, primary.at(-1).N], N: pick.N, demand: pick }
} else {
  selection = { rule: 'equal-margin fallback', feasibleRange: null, N: equalMargin.N, demand: equalMargin }
}

const out = {
  source: file, metadata, valid, invalid, bins: Number(bins), rendererForModel: r1,
  rows,
  model: Object.fromEntries(Object.entries(model).map(([k, v]) => [k, { a: v.a, bPerMegacell: v.b * 1e6, r2: v.r2, maxRelResidual: v.maxRelResidual }])),
  measuredDemand: rows.map(r => ({ N: r.N, ...demand(r.N, measuredAt(r.N)) })),
  crossovers: { mainSaturates: firstAbove('main', 1000), transWorkerSaturates: firstAbove('transWorker', 1000), offWorkerSaturates: firstAbove('offWorker', 1000) },
  mainToTransWorkerRatioAtSelection: ratioAt(selection.N),
  selection,
}
const dir = dirname(file)
writeFileSync(join(dir, 'calibration.json'), JSON.stringify(out, null, 1))

const pct = x => fmt(x / 10, 0) + '%'
const md = []
md.push(`# Calibration (E2/E3 preview) — ${metadata.label}`, '')
md.push(`Chrome ${metadata.browserVersion} · ${metadata.cpu} · ${metadata.platform} · git ${metadata.git.revision.slice(0, 8)}${metadata.git.dirty ? ' (dirty)' : ''} · run valid: **${valid}**${invalid.length ? ' ' + invalid.join('; ') : ''}`, '')
md.push(`Preset ${result.config.preset}. Kernels timed on the states at step ${result.config.earlyStep} and ${result.config.lateStep}; summary, copies and draws on the step-${result.config.lateStep} state. ${result.config.rounds} rounds, rotated order. Medians in ms. performance.now() resolution 0.1 ms (not cross-origin isolated): each kernel sample runs 2–40 steps (aiming at about 250 ms), summary and copy samples repeat until 100 ms have passed, draws are timed one by one.`, '')
md.push('## Kernel ladder (E2): ms/step, early → late, drift', '')
md.push('| N | K0 | K0_noPow | K1 | K0 drift | K0_noPow drift | K1 drift | K1 speedup (early/late) |', '|---|---|---|---|---|---|---|---|')
for (const r of rows) md.push(`| ${r.N} | ${fmt(r.K0.early)} → ${fmt(r.K0.late)} | ${fmt(r.K0_noPow.early)} → ${fmt(r.K0_noPow.late)} | ${fmt(r.K1.early)} → ${fmt(r.K1.late)} | ${fmt(100 * r.drift.K0, 1)}% | ${fmt(100 * r.drift.K0_noPow, 1)}% | ${fmt(100 * r.drift.K1, 1)}% | ${fmt(r.speedupK1.early, 2)}× / ${fmt(r.speedupK1.late, 2)}× |`)
md.push('', '## Summary and copy costs: ms', '')
md.push('| N | s (summary) | p (pooled A,Q copy) | draft 4-field slice copy |', '|---|---|---|---|')
for (const r of rows) md.push(`| ${r.N} | ${fmt(r.s, 3)} | ${fmt(r.p, 3)} | ${fmt(r.pDraft, 3)} |`)
md.push('', '## Renderer ladder (E3): ms/draw, median (p95)', '')
const rk = Object.keys(rows[0].rMain)
const wk = Object.keys(rows[0].rWorker)
md.push(`| N | ${rk.map(k => k + ' main').join(' | ')} | ${wk.map(k => k + ' worker').join(' | ')} | R1 worker round trip |`, `|---|${rk.map(() => '---').join('|')}|${wk.map(() => '---').join('|')}|---|`)
for (const r of rows) md.push(`| ${r.N} | ${rk.map(k => `${fmt(r.rMain[k])} (${fmt(r.rMainP95[k])})`).join(' | ')} | ${wk.map(k => fmt(r.rWorker[k])).join(' | ')} | ${fmt(r.roundTrip[r1])} |`)
md.push('', `LUT exact-bin fraction: ${Object.entries(result.lut).map(([b, f]) => `${b} bins: AHL ${fmt(100 * f.ahl, 1)}%, biomass ${fmt(100 * f.biomass, 1)}%`).join('; ')}. Model uses **${r1}**.`, '')
md.push('## Linear fits (value = a + b·N²)', '')
md.push('| term | a (ms) | b (ms per megacell) | R² | max rel. residual |', '|---|---|---|---|---|')
for (const [k, v] of Object.entries(out.model)) md.push(`| ${k} | ${fmt(v.a, 3)} | ${fmt(v.bPerMegacell, 3)} | ${fmt(v.r2, 4)} | ${fmt(100 * v.maxRelResidual, 1)}% |`)
md.push('', '## Predicted thread demand at 120 SPS / 60 draws/s (b=2, k=1), % of one thread', '')
md.push('| N | Main-Direct main | W-Transfer worker | W-Transfer main | W-Offscreen worker |', '|---|---|---|---|---|')
for (const d of out.measuredDemand) md.push(`| ${d.N} (measured terms) | ${pct(d.main)} | ${pct(d.transWorker)} | ${pct(d.transMain)} | ${pct(d.offWorker)} |`)
md.push('', `Fitted crossovers (first multiple of 16 at ≥ 100%): Main-Direct ${out.crossovers.mainSaturates}, W-Offscreen worker ${out.crossovers.offWorkerSaturates}, W-Transfer worker ${out.crossovers.transWorkerSaturates}.`, '')
md.push(`**N_mid (provisional): ${selection.N}** via ${selection.rule}${selection.feasibleRange ? ` (feasible band ${selection.feasibleRange[0]}–${selection.feasibleRange[1]})` : ''}: Main-Direct ${pct(selection.demand.main)}, W-Transfer worker ${pct(selection.demand.transWorker)}, W-Offscreen worker ${pct(selection.demand.offWorker)}; D_main/D_worker ratio ${fmt(out.mainToTransWorkerRatioAtSelection, 3)} (primary rule needs ≥ 1.222).`)
if (rows[0].mainSplit) {
  md.push('', '## Draw phase split: ms, median (setup / pixel fill / putImageData)', '')
  md.push('| N | R0 main | R0_cached main | ' + r1 + ' main | ' + r1 + ' worker (fill / put) | put share of ' + r1 + ' main |', '|---|---|---|---|---|---|')
  for (const r of rows) {
    const t = k => r.mainSplit[k] ? `${fmt(r.mainSplit[k].setup)} / ${fmt(r.mainSplit[k].fill)} / ${fmt(r.mainSplit[k].put)}` : '—'
    const w = r.workerSplit[r1]
    const m = r.mainSplit[r1]
    md.push(`| ${r.N} | ${t('R0')} | ${t('R0_cached')} | ${t(r1)} | ${fmt(w.fill)} / ${fmt(w.put)} | ${fmt(100 * m.put / (m.setup + m.fill + m.put), 0)}% |`)
  }
}
if (result.powProbeNsPerElement) {
  const p = result.powProbeNsPerElement
  const cls = Object.keys(Object.values(p)[0])
  md.push('', '## `x ** n` value-class probe (n = 4): ns per element', '')
  md.push(`| loop | ${cls.join(' | ')} |`, `|---|${cls.map(() => '---').join('|')}|`)
  for (const [loop, v] of Object.entries(p)) md.push(`| ${loop} | ${cls.map(c => fmt(v[c], 2)).join(' | ')} |`)
}
const e4 = [768, 1024, selection.N, 2048].map(N => ({ N, ...demand(N, fitted) }))
out.e4Grids = e4
writeFileSync(join(dir, 'calibration.json'), JSON.stringify(out, null, 1))
md.push('', '## Proposed E4 grid set (fitted model), % of one thread', '')
md.push('| N | Main-Direct main | W-Transfer worker | W-Transfer main | W-Offscreen worker |', '|---|---|---|---|---|')
for (const d of e4) md.push(`| ${d.N} | ${pct(d.main)} | ${pct(d.transWorker)} | ${pct(d.transMain)} | ${pct(d.offWorker)} |`)
writeFileSync(join(dir, 'calibration.md'), md.join('\n') + '\n')
console.log(md.join('\n'))
