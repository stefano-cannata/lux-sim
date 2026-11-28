import './styles/index.css'
import 'uplot/dist/uPlot.min.css'
import { formatSpeedReadout, getSpeedTier, SPEED_TIERS } from './app/speed'
import { summarizeGrid, type EngineSummary } from './simulation/engine'
import { createEmptyGrid } from './simulation/grid'
import { stepK1 } from './simulation/kernels'
import { createDefaultParams, GRID_SIZES } from './simulation/params'
import { applyPreset, getPresetOption, PRESET_OPTIONS } from './simulation/presets'
import { createQuorumTracker } from './simulation/quorum-tracker'
import { createPlaybackLoop } from './app/playback-loop'
import type { BrushLayer, BrushMode, OverlayState } from './types/app'
import type { ModelParams, PresetId } from './types/state'
import { renderMissionControl, renderInspector } from './ui/app-markup'
import type { AColorScale } from './ui/canvas-renderer'
import { createCharts } from './ui/charts'
import { collectDiskIndices, screenToGridCell, strokeCells } from './ui/controls'
import { createAppShell } from './ui/dom'
import { createRenderer } from './ui/renderers'
import {
  formatFieldSize,
  formatSliderReadout,
  renderCanvasHud,
  renderOutputsReadout,
  renderRuntimeMetricsReadout,
  resetRuntimeMetricsReadout,
} from './ui/readouts'
import { createRuntimeMetrics } from './ui/runtime-metrics'
import { createSeriesBuffer } from './ui/series-buffer'

const DEFAULT_GRID_SIZE = 128
const INITIAL_PRESET: PresetId = 'S1'
const INITIAL_SPEED_TIER_VALUE = 5 // 60 steps/s
const MAX_CATCH_UP_STEPS = 8

const DEFAULT_A_COLOR_SCALE: AColorScale = {
  mode: 'absolute',
  ceiling: 5,
}

type NumericParamKey = Exclude<keyof ModelParams, 'growthEnabled'>

const PARAM_SLIDER_BINDINGS = [
  ['param-D', 'D'],
  ['param-delta', 'delta'],
  ['param-theta', 'theta'],
  ['param-alpha1', 'alpha1'],
  ['param-alpha0', 'alpha0'],
  ['param-tau', 'tau'],
  ['param-n', 'n'],
  ['param-BPaint', 'BPaint'],
  ['param-EPaint', 'EPaint'],
  ['param-mu', 'mu'],
  ['param-K', 'K'],
  ['param-DB', 'DB'],
] as const satisfies readonly (readonly [string, NumericParamKey])[]

export function bootstrapApp(): void {
  const app = document.querySelector<HTMLDivElement>('#app')

  if (!app) {
    throw new Error('Missing #app root')
  }

  const shell = createAppShell(app)
  let grid = createEmptyGrid(DEFAULT_GRID_SIZE)
  const params = createDefaultParams()
  const biomassActiveBuffer = createSeriesBuffer(1000)
  const charts = createCharts(shell.chartA)
  const runtimeMetrics = createRuntimeMetrics(() => performance.now())
  const quorumTracker = createQuorumTracker(params.quorumFraction)
  let simTime = 0
  let currentPreset: PresetId = INITIAL_PRESET
  let lastChartStamp = 0
  let activeLayer: BrushLayer = 'B'
  let brushMode: BrushMode = 'paint'
  let isRunning = false
  let targetSps: number = getSpeedTier(INITIAL_SPEED_TIER_VALUE)
  let brushRadius = 4

  const query = <T extends Element>(selector: string): T => {
    const element = shell.root.querySelector<T>(selector)

    if (!element) {
      throw new Error(`Missing app element: ${selector}`)
    }

    return element
  }

  const fieldSize = (): string => formatFieldSize(grid.size)

  function getOverlayState(): OverlayState {
    return {
      showAhlHaze: query<HTMLInputElement>('#show-ahl').checked,
      showQuorumGlow: query<HTMLInputElement>('#show-quorum').checked,
      showQuenchBoundary: query<HTMLInputElement>('#show-quench-boundary').checked,
    }
  }

  function updateOutputsReadout(): void {
    renderOutputsReadout(shell, {
      snapshot: quorumTracker.snapshot(),
      simTime,
      fieldSize: fieldSize(),
    })
  }

  function syncPresetDescription(): void {
    query<HTMLElement>('#preset-description').textContent = getPresetOption(currentPreset).description
  }

  function recordSummary(summary: EngineSummary, forceChart = false): void {
    quorumTracker.observe(summary.simTime, summary.biomassActiveFraction)
    updateOutputsReadout()

    const now = performance.now()
    if (!forceChart && now - lastChartStamp < 100) {
      return
    }

    lastChartStamp = now
    biomassActiveBuffer.push(summary.simTime, summary.biomassActiveFraction)
    charts.update(biomassActiveBuffer.x, biomassActiveBuffer.y)
  }

  const renderer = createRenderer('R1')

  function renderScene(): void {
    const overlay = getOverlayState()
    const visibleLayers = [
      'Biomass',
      overlay.showAhlHaze ? 'AHL haze' : '',
      overlay.showQuorumGlow ? 'Quorum glow' : '',
      overlay.showQuenchBoundary ? 'QQ boundary' : '',
    ].filter(Boolean).join(' + ')

    // R1 (lookup-table renderer), the same renderer the measured architectures use.
    // grid.A and grid.Q are re-read every frame: K1 swaps them with the scratch buffers.
    renderer.draw(shell.canvas, {
      size: grid.size,
      A: grid.A,
      B: grid.B,
      Q: grid.Q,
      E: grid.E,
      colorScale: DEFAULT_A_COLOR_SCALE,
      showAhlHaze: overlay.showAhlHaze,
      showQuorumGlow: overlay.showQuorumGlow,
      showQuenchBoundary: overlay.showQuenchBoundary,
    })
    renderCanvasHud(shell, {
      snapshot: quorumTracker.snapshot(),
      visibleLayers,
      gridSize: grid.size,
      fieldSize: fieldSize(),
      brushMode,
      activeLayer,
      brushRadius,
      quorumFraction: params.quorumFraction,
    })
  }

  function refreshObservations(forceChart = false): void {
    recordSummary(summarizeGrid(grid, simTime), forceChart)
  }

  function advanceSimulation(steps: number, forceChart = false): void {
    // K1, the optimized kernel the measured architectures use (bit-identical to K0 without Math.pow).
    simTime = stepK1(grid, params, steps, simTime)
    refreshObservations(forceChart)
  }

  function renderRuntimeSnapshot(): void {
    renderRuntimeMetricsReadout(shell, runtimeMetrics.snapshot({ targetSps }))
  }

  const playback = createPlaybackLoop(
    (steps) => {
      advanceSimulation(steps)
      runtimeMetrics.recordSteps(steps)
    },
    () => {
      renderScene()
      runtimeMetrics.recordRender()
      renderRuntimeSnapshot()
    },
    () => targetSps,
    MAX_CATCH_UP_STEPS,
  )

  function pauseLoops(): void {
    playback.pause()
    isRunning = false
  }

  function resetRuntimeState(): void {
    simTime = 0
    lastChartStamp = 0
    biomassActiveBuffer.clear()
    runtimeMetrics.reset()
    resetRuntimeMetricsReadout(shell)
    quorumTracker.reset()
  }

  function resetSimulation(options: { gridSize?: number; preset?: PresetId } = {}): void {
    pauseLoops()

    if (options.gridSize !== undefined) {
      grid = createEmptyGrid(options.gridSize)
    }

    if (options.preset !== undefined) {
      currentPreset = options.preset
      syncPresetDescription()
    }

    resetRuntimeState()
    applyPreset(grid, currentPreset)
    refreshObservations(true)
    renderScene()
  }

  renderMissionControl(shell, {
    currentPreset,
    initialSpeedTierValue: INITIAL_SPEED_TIER_VALUE,
    presetOptions: PRESET_OPTIONS,
    speedTierCount: SPEED_TIERS.length,
  })
  renderInspector(shell, {
    brushRadius,
    gridSize: grid.size,
    gridSizes: GRID_SIZES,
    params,
  })

  const speedInput = query<HTMLInputElement>('#param-speed')
  const speedReadout = query<HTMLElement>('[data-readout-for="param-speed"]')
  const syncSpeedReadout = (): void => {
    speedReadout.textContent = formatSpeedReadout(getSpeedTier(Number(speedInput.value)), params.dt)
  }
  const syncSliderReadout = (id: string): void => {
    const input = shell.root.querySelector<HTMLInputElement>(`#${id}`)
    const readout = shell.root.querySelector<HTMLElement>(`[data-readout-for="${id}"]`)

    if (!input || !readout) {
      return
    }

    readout.textContent = formatSliderReadout(input, id)
  }
  const syncAllReadouts = (): void => {
    syncSpeedReadout()
    syncSliderReadout('brush-radius')
    syncSliderReadout('param-quorumFraction')

    for (const [id] of PARAM_SLIDER_BINDINGS) {
      syncSliderReadout(id)
    }
  }

  shell.root.querySelectorAll<HTMLButtonElement>('[data-inspector-tab]').forEach((tab) => {
    tab.onclick = () => {
      const target = tab.dataset.inspectorTab
      shell.root.querySelectorAll<HTMLButtonElement>('[data-inspector-tab]').forEach((candidate) => {
        candidate.classList.toggle('is-active', candidate === tab)
      })
      shell.root.querySelectorAll<HTMLElement>('[data-inspector-panel]').forEach((panel) => {
        panel.classList.toggle('is-active', panel.dataset.inspectorPanel === target)
      })
    }
  })

  query<HTMLSelectElement>('#brush-layer').onchange = (event) => {
    activeLayer = (event.target as HTMLSelectElement).value as BrushLayer
    renderScene()
  }

  query<HTMLSelectElement>('#brush-mode').onchange = (event) => {
    brushMode = (event.target as HTMLSelectElement).value as BrushMode
    renderScene()
  }

  speedInput.oninput = (event) => {
    targetSps = getSpeedTier(parseInt((event.target as HTMLInputElement).value, 10))
    syncSpeedReadout()
    renderScene()
  }

  const bindFloatParam = (id: string, key: NumericParamKey): void => {
    const input = query<HTMLInputElement>(`#${id}`)
    const readout = query<HTMLElement>(`[data-readout-for="${id}"]`)

    input.oninput = (event) => {
      params[key] = parseFloat((event.target as HTMLInputElement).value)
      readout.textContent = formatSliderReadout(input, id)
    }
  }

  for (const [id, key] of PARAM_SLIDER_BINDINGS) {
    bindFloatParam(id, key)
  }

  const quorumFractionInput = query<HTMLInputElement>('#param-quorumFraction')
  const quorumFractionReadout = query<HTMLElement>('[data-readout-for="param-quorumFraction"]')
  quorumFractionInput.oninput = (event) => {
    const nextValue = parseFloat((event.target as HTMLInputElement).value)
    params.quorumFraction = nextValue
    quorumTracker.setThreshold(nextValue)
    quorumFractionReadout.textContent = formatSliderReadout(quorumFractionInput, 'param-quorumFraction')
    refreshObservations(true)
    renderScene()
  }

  const brushRadiusInput = query<HTMLInputElement>('#brush-radius')
  const brushRadiusReadout = query<HTMLElement>('[data-readout-for="brush-radius"]')
  brushRadiusInput.oninput = (event) => {
    const value = (event.target as HTMLInputElement).value
    brushRadius = parseInt(value, 10)
    brushRadiusReadout.textContent = value
    renderScene()
  }

  query<HTMLSelectElement>('#grid-size').onchange = (event) => {
    const newSize = parseInt((event.target as HTMLSelectElement).value, 10)
    resetSimulation({ gridSize: newSize })
  }

  query<HTMLSelectElement>('#preset').onchange = (event) => {
    resetSimulation({ preset: (event.target as HTMLSelectElement).value as PresetId })
  }

  query<HTMLInputElement>('#show-ahl').onchange = () => renderScene()
  query<HTMLInputElement>('#show-quorum').onchange = () => renderScene()
  query<HTMLInputElement>('#show-quench-boundary').onchange = () => renderScene()

  const growthEnabledInput = query<HTMLInputElement>('#growth-enabled')
  const growthSliderIds = ['param-mu', 'param-K', 'param-DB'] as const
  const setGrowthSlidersDisabled = (disabled: boolean): void => {
    for (const sliderId of growthSliderIds) {
      query<HTMLInputElement>(`#${sliderId}`).disabled = disabled
    }
  }
  const syncGrowthControls = (): void => {
    growthEnabledInput.checked = params.growthEnabled
    setGrowthSlidersDisabled(!params.growthEnabled)
    query<HTMLElement>('[data-growth-panel]').hidden = !params.growthEnabled
  }
  growthEnabledInput.onchange = (event) => {
    params.growthEnabled = (event.target as HTMLInputElement).checked
    syncGrowthControls()
  }

  // Brush: a click paints one dab; dragging with the button held paints along the path.
  // Every merged pointer position (getCoalescedEvents) is used and dabs are interpolated
  // between them, so fast drags leave no gaps.
  let strokePointer: number | null = null
  let strokeLast: { x: number; y: number } | null = null

  const applyBrush = (cx: number, cy: number): void => {
    for (const index of collectDiskIndices(grid.size, cx, cy, brushRadius)) {
      if (brushMode === 'paint' && activeLayer === 'B') {
        grid.B[index] = params.BPaint
      }

      if (brushMode === 'paint' && activeLayer === 'E') {
        grid.E[index] = params.EPaint
      }

      if (brushMode === 'erase' && activeLayer === 'B') {
        grid.B[index] = 0
      }

      if (brushMode === 'erase' && activeLayer === 'E') {
        grid.E[index] = 0
      }
    }
  }

  /** Grid cell under a pointer sample, or null when the sample lies outside the canvas. */
  const brushCell = (sample: { offsetX: number; offsetY: number }): { x: number; y: number } | null => {
    const canvasPixels = shell.canvas.clientWidth || shell.canvas.width || grid.size
    if (sample.offsetX < 0 || sample.offsetY < 0 || sample.offsetX >= canvasPixels || sample.offsetY >= canvasPixels) {
      return null
    }
    return screenToGridCell(grid.size, canvasPixels, sample.offsetX, sample.offsetY)
  }

  const endStroke = (): void => {
    strokePointer = null
    strokeLast = null
  }

  shell.canvas.onpointerdown = (event) => {
    const cell = brushCell(event)
    if (!cell) {
      return
    }
    shell.canvas.setPointerCapture?.(event.pointerId)
    strokePointer = event.pointerId
    strokeLast = cell
    applyBrush(cell.x, cell.y)
    refreshObservations(true)
    renderScene()
  }

  shell.canvas.onpointermove = (event) => {
    if (strokePointer === null || event.pointerId !== strokePointer) {
      return
    }
    if (!(event.buttons & 1)) {
      endStroke()
      return
    }
    const merged = event.getCoalescedEvents?.() ?? []
    for (const sample of merged.length > 0 ? merged : [event]) {
      const cell = brushCell(sample)
      if (!cell) {
        strokeLast = null // left the canvas: restart the segment when the pointer comes back
        continue
      }
      for (const dab of strokeLast ? strokeCells(strokeLast, cell, brushRadius) : [cell]) {
        applyBrush(dab.x, dab.y)
      }
      strokeLast = cell
    }
    // While playing, the next frame shows the paint; while paused, show it now.
    if (!isRunning) {
      refreshObservations(true)
      renderScene()
    }
  }

  shell.canvas.onpointerup = endStroke
  shell.canvas.onpointercancel = endStroke
  shell.canvas.onlostpointercapture = endStroke

  const play = (): void => {
    if (document.hidden) {
      return
    }

    if (!isRunning) {
      runtimeMetrics.reset()
      resetRuntimeMetricsReadout(shell)
    }

    isRunning = true
    playback.play()
  }
  query<HTMLButtonElement>('#play').onclick = play

  query<HTMLButtonElement>('#pause').onclick = () => {
    pauseLoops()
  }

  query<HTMLButtonElement>('#step').onclick = () => {
    pauseLoops()
    advanceSimulation(1, true)
    renderScene()
  }
  query<HTMLButtonElement>('#reset').onclick = () => resetSimulation()

  const onVisibilityChange = (): void => {
    if (document.hidden) {
      pauseLoops()
    }
  }
  document.addEventListener('visibilitychange', onVisibilityChange)
  window.addEventListener('beforeunload', () => {
    pauseLoops()
    document.removeEventListener('visibilitychange', onVisibilityChange)
    charts.destroy()
  }, { once: true })

  syncPresetDescription()
  syncAllReadouts()
  syncGrowthControls()
  resetSimulation()
}

function showStartupError(error: unknown) {
  const root = document.querySelector('#app')!
  root.textContent = 'Execution could not start: ' + String(error) + '. Reload to retry.'
}
const search = new URLSearchParams(location.search)
const bench = search.get('bench')
if (search.has('record')) {
  void import('./arch/record').then(({ runRecordPage }) => runRecordPage(search)).catch(showStartupError)
} else if (search.has('arch')) {
  void import('./arch/page').then(({ runArchPage }) => runArchPage(search)).catch(showStartupError)
} else if (bench === 'micro') {
  void import('./bench/micro').then(({ runMicroBench }) => runMicroBench(new URLSearchParams(location.search))).catch(showStartupError)
} else if (bench === 'coalesce') {
  void import('./bench/coalesce').then(({ runCoalesceProbe }) => runCoalesceProbe(search)).catch(showStartupError)
} else if (bench === 'input-clock') {
  void import('./bench/input-clock').then(({ runInputClockProbe }) => runInputClockProbe()).catch(showStartupError)
} else {
  bootstrapApp()
}
