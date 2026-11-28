import type { QuorumSnapshot } from '../simulation/quorum-tracker'
import { formatModelTime } from '../simulation/units'
import type { BrushLayer, BrushMode } from '../types/app'
import type { AppShell } from './dom'

type RuntimeMetricsSnapshot = {
  fps: number
  targetSps: number
  actualSps: number
}

type OutputsReadoutState = {
  snapshot: QuorumSnapshot
  simTime: number
  fieldSize: string
}

type CanvasHudState = {
  snapshot: QuorumSnapshot
  visibleLayers: string
  gridSize: number
  fieldSize: string
  brushMode: BrushMode
  activeLayer: BrushLayer
  brushRadius: number
  quorumFraction: number
}

export function formatFieldSize(gridSize: number): string {
  return `${gridSize} × ${gridSize} cells`
}

export function formatTimeToQuorum(timeToQuorum: number | null): string {
  if (timeToQuorum === null) {
    return '—'
  }

  return formatModelTime(timeToQuorum)
}

export function formatSliderReadout(input: HTMLInputElement, id: string): string {
  if (id === 'param-alpha0') {
    return input.valueAsNumber.toFixed(4)
  }

  if (id === 'param-delta' || id === 'param-DB' || id === 'param-mu') {
    return input.valueAsNumber.toFixed(3)
  }

  if (id === 'param-tau' || id === 'param-BPaint' || id === 'param-EPaint') {
    return input.valueAsNumber.toFixed(1)
  }

  if (id === 'param-quorumFraction' || id === 'param-K') {
    return input.valueAsNumber.toFixed(2)
  }

  return input.value
}

export function renderOutputsReadout(shell: AppShell, state: OutputsReadoutState): void {
  const clockReadout = shell.root.querySelector<HTMLElement>('[data-metric="clock"]')
  const onFractionReadouts = shell.root.querySelectorAll<HTMLElement>('[data-metric="on-fraction"]')
  const timeToQuorumReadouts = shell.root.querySelectorAll<HTMLElement>('[data-metric="time-to-quorum"]')
  const fieldSizeReadouts = shell.root.querySelectorAll<HTMLElement>('[data-metric="field-size"]')

  if (clockReadout) {
    clockReadout.textContent = formatModelTime(state.simTime)
  }

  for (const onFractionReadout of onFractionReadouts) {
    onFractionReadout.textContent = state.snapshot.onFraction.toFixed(3)
  }

  for (const timeToQuorumReadout of timeToQuorumReadouts) {
    timeToQuorumReadout.textContent = formatTimeToQuorum(state.snapshot.timeToQuorum)
  }

  for (const fieldSizeReadout of fieldSizeReadouts) {
    fieldSizeReadout.textContent = state.fieldSize
  }
}

export function renderRuntimeMetricsReadout(shell: AppShell, snapshot: RuntimeMetricsSnapshot): void {
  const fpsReadout = shell.root.querySelector<HTMLElement>('[data-metric="fps"]')
  const targetSpsReadout = shell.root.querySelector<HTMLElement>('[data-metric="target-sps"]')
  const actualSpsReadout = shell.root.querySelector<HTMLElement>('[data-metric="actual-sps"]')

  if (!fpsReadout || !targetSpsReadout || !actualSpsReadout) {
    return
  }

  fpsReadout.textContent = String(snapshot.fps)
  targetSpsReadout.textContent = String(snapshot.targetSps)
  actualSpsReadout.textContent = String(snapshot.actualSps)
}

export function resetRuntimeMetricsReadout(shell: AppShell): void {
  renderRuntimeMetricsReadout(shell, {
    fps: 0,
    targetSps: 0,
    actualSps: 0,
  })
}

export function renderCanvasHud(shell: AppShell, state: CanvasHudState): void {
  shell.canvasHud.innerHTML = `
    <div class="hud-badge hud-top-left">${state.visibleLayers}</div>
    <div class="hud-badge hud-top-right">${state.gridSize}<span class="hud-dim">²</span> · ${state.fieldSize}</div>
    <div class="hud-badge hud-bottom-left">${state.brushMode === 'paint' ? 'Paint' : 'Erase'} ${state.activeLayer} · r=${state.brushRadius}</div>
    <div class="hud-badge hud-bottom-right">Bio ON ${state.snapshot.onFraction.toFixed(3)} · quorum ${state.quorumFraction.toFixed(2)}</div>
  `
}
