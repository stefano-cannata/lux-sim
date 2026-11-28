import type { PresetOption } from '../simulation/presets'
import type { ModelParams, PresetId } from '../types/state'
import type { AppShell } from './dom'
import { formatFieldSize } from './readouts'

type MissionControlOptions = {
  currentPreset: PresetId
  initialSpeedTierValue: number
  presetOptions: PresetOption[]
  speedTierCount: number
}

type InspectorOptions = {
  brushRadius: number
  gridSize: number
  gridSizes: readonly number[]
  params: ModelParams
}

function renderPresetOptions(options: PresetOption[], currentPreset: PresetId): string {
  return options
    .map(({ id, label }) => `<option value="${id}"${id === currentPreset ? ' selected' : ''}>${label}</option>`)
    .join('')
}

function renderGridSizeOptions(gridSizes: readonly number[], currentSize: number): string {
  return gridSizes
    .map((size) => `<option value="${size}"${size === currentSize ? ' selected' : ''}>${size}x${size}</option>`)
    .join('')
}

export function renderMissionControl(shell: AppShell, options: MissionControlOptions): void {
  const currentPreset = options.presetOptions.find(({ id }) => id === options.currentPreset)

  if (!currentPreset) {
    throw new Error(`Unknown preset id: ${options.currentPreset}`)
  }

  shell.missionControl.innerHTML = `
    <div class="preset-cluster">
      <span class="mission-kicker">Preset</span>
      <select id="preset" class="preset-select">
        ${renderPresetOptions(options.presetOptions, options.currentPreset)}
      </select>
      <span id="preset-description" class="preset-description">${currentPreset.description}</span>
    </div>
    <div class="run-cluster">
      <button id="play" class="btn-primary compact-button">Play</button>
      <button id="pause" class="compact-button">Pause</button>
      <button id="step" class="compact-button" title="Pause and advance one numerical step">Step</button>
      <button id="reset" class="btn-danger compact-button">Reset</button>
    </div>
    <label class="speed-control">
      <span>Speed</span>
      <input type="range" id="param-speed" min="1" max="${options.speedTierCount}" step="1" value="${options.initialSpeedTierValue}">
      <span data-readout-for="param-speed" class="control-readout persistent-readout"></span>
    </label>
    <div class="mission-readouts">
      <div><span>Model t</span><strong data-metric="clock">0.0 tu</strong></div>
      <div><span>Bio ON</span><strong data-metric="on-fraction">0.000</strong></div>
      <div><span title="First observed crossing since reset or the latest threshold change">Quorum t</span><strong data-metric="time-to-quorum">—</strong></div>
    </div>
  `
}

export function renderInspector(shell: AppShell, options: InspectorOptions): void {
  shell.controls.innerHTML = `
    <div class="inspector-tabs" role="tablist" aria-label="Inspector sections">
      <button type="button" class="inspector-tab is-active" data-inspector-tab="tune">Tune</button>
      <button type="button" class="inspector-tab" data-inspector-tab="paint">Paint</button>
      <button type="button" class="inspector-tab" data-inspector-tab="view">View</button>
      <button type="button" class="inspector-tab" data-inspector-tab="engine">Engine</button>
    </div>

    <div class="inspector-panel is-active" data-inspector-panel="tune">
      <div class="control-group">
        <div class="group-title">Signal Transport</div>
        <label><span>AHL diffusion (D)</span> <input type="range" id="param-D" min="0.1" max="2.0" step="0.05" value="${options.params.D}"> <span data-readout-for="param-D" class="control-readout"></span></label>
        <label><span>AHL decay (delta)</span> <input type="range" id="param-delta" min="0.005" max="0.05" step="0.001" value="${options.params.delta}"> <span data-readout-for="param-delta" class="control-readout"></span></label>
      </div>

      <div class="control-group">
        <div class="group-title">Activation</div>
        <label><span>Activation threshold (theta)</span> <input type="range" id="param-theta" min="0.05" max="1.0" step="0.01" value="${options.params.theta}"> <span data-readout-for="param-theta" class="control-readout"></span></label>
        <label><span>Hill steepness (n)</span> <input type="range" id="param-n" min="1" max="8" step="1" value="${options.params.n}"> <span data-readout-for="param-n" class="control-readout"></span></label>
        <label><span>Quorum fraction</span> <input type="range" id="param-quorumFraction" min="0.01" max="0.5" step="0.01" value="${options.params.quorumFraction}"> <span data-readout-for="param-quorumFraction" class="control-readout"></span></label>
        <p class="control-hint">Changing quorum fraction starts a new crossing observation at the current model time.</p>
      </div>

      <div class="control-group">
        <div class="group-title">Feedback</div>
        <label><span>Feedback gain (alpha1)</span> <input type="range" id="param-alpha1" min="0" max="0.2" step="0.005" value="${options.params.alpha1}"> <span data-readout-for="param-alpha1" class="control-readout"></span></label>
        <label><span>Basal production (alpha0)</span> <input type="range" id="param-alpha0" min="0" max="0.05" step="0.0005" value="${options.params.alpha0}"> <span data-readout-for="param-alpha0" class="control-readout"></span></label>
        <label><span>Response time (tau)</span> <input type="range" id="param-tau" min="0.5" max="20" step="0.5" value="${options.params.tau}"> <span data-readout-for="param-tau" class="control-readout"></span></label>
      </div>

      <div class="control-group">
        <div class="group-title">Growth</div>
        <label class="checkbox-label"><input type="checkbox" id="growth-enabled" /> <span>Enable growth</span></label>
        <div data-growth-panel>
          <label><span>Growth rate (mu)</span> <input type="range" id="param-mu" min="0" max="0.2" step="0.005" value="${options.params.mu}" disabled> <span data-readout-for="param-mu" class="control-readout"></span></label>
          <label><span>Carrying capacity (K)</span> <input type="range" id="param-K" min="0.5" max="2.0" step="0.05" value="${options.params.K}" disabled> <span data-readout-for="param-K" class="control-readout"></span></label>
          <label><span>Biomass diffusion (DB)</span> <input type="range" id="param-DB" min="0" max="0.05" step="0.001" value="${options.params.DB}" disabled> <span data-readout-for="param-DB" class="control-readout"></span></label>
        </div>
      </div>
    </div>

    <div class="inspector-panel" data-inspector-panel="paint">
      <div class="control-group">
        <div class="group-title">Brush</div>
        <label>
          <span>Layer</span>
          <select id="brush-layer">
            <option value="B">Biomass Density (B)</option>
            <option value="E">Quenching (E)</option>
          </select>
        </label>
        <label>
          <span>Mode</span>
          <select id="brush-mode">
            <option value="paint">Paint</option>
            <option value="erase">Erase</option>
          </select>
        </label>
        <label><span>Radius</span> <input type="range" id="brush-radius" min="1" max="16" step="1" value="${options.brushRadius}"> <span data-readout-for="brush-radius" class="control-readout"></span></label>
        <label><span>Biomass density</span> <input type="range" id="param-BPaint" min="0.1" max="1.0" step="0.05" value="${options.params.BPaint.toFixed(1)}"> <span data-readout-for="param-BPaint" class="control-readout"></span></label>
        <label><span>Quenching intensity</span> <input type="range" id="param-EPaint" min="0.0" max="0.5" step="0.05" value="${options.params.EPaint.toFixed(1)}"> <span data-readout-for="param-EPaint" class="control-readout"></span></label>
      </div>
    </div>

    <div class="inspector-panel" data-inspector-panel="view">
      <div class="control-group">
        <div class="group-title">Overlays</div>
        <p class="control-hint">Biomass density is always visible. These controls add only the chemical haze, activation glow, and optional QQ outline.</p>
        <label class="checkbox-label"><input type="checkbox" id="show-ahl" checked /> <span><i class="swatch swatch-ahl"></i>AHL haze</span></label>
        <label class="checkbox-label"><input type="checkbox" id="show-quorum" checked /> <span><i class="swatch swatch-quorum"></i>Quorum glow</span></label>
        <label class="checkbox-label"><input type="checkbox" id="show-quench-boundary" /> <span><i class="swatch swatch-quench"></i>QQ boundary</span></label>
      </div>
    </div>

    <div class="inspector-panel" data-inspector-panel="engine">
      <div class="control-group">
        <div class="group-title">Environment</div>
        <label>
          <span>Grid size</span>
          <select id="grid-size">
            ${renderGridSizeOptions(options.gridSizes, options.gridSize)}
          </select>
        </label>
        <p class="control-hint"><span data-metric="field-size">${formatFieldSize(options.gridSize)}</span> · grid spacing = ${options.params.dx} model unit</p>
      </div>
      <div class="control-group">
        <div class="group-title">Engine</div>
        <p class="control-hint">Playback targets N steps per real second and draws once per animation frame. With dt=${options.params.dt}, 1 step advances ${options.params.dt} model time units. Step pauses playback and advances exactly one step.</p>
        <p class="control-hint">Playback runs at most 8 steps per frame and drops excess catch-up work. Hiding the tab pauses playback; press Play to resume.</p>
        <div class="runtime-metrics">
          <div class="runtime-metric"><span>FPS</span> <span data-metric="fps" class="runtime-metric-value">0</span></div>
          <div class="runtime-metric"><span>Target SPS</span> <span data-metric="target-sps" class="runtime-metric-value">0</span></div>
          <div class="runtime-metric"><span>Actual SPS</span> <span data-metric="actual-sps" class="runtime-metric-value">0</span></div>
        </div>
      </div>
    </div>
  `
}
