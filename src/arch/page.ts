import { createDefaultParams } from '../simulation/params'
import { screenToGridCell } from '../ui/controls'
import { ARCH_KINDS, createArchitecture, type ArchConfig, type ArchKind, type Architecture } from './index'
import type { DrawRecord } from './env'

/**
 * `/?arch=<main-direct|w-transfer|w-offscreen>&n=<grid>`: runs one architecture with the
 * common policy from preset S1 pre-advanced by 200 steps, shows live rates, and accepts
 * brush painting on the canvas. Exposes `window.__arch` for automation.
 */
export async function runArchPage(search: URLSearchParams): Promise<void> {
  const kind = (ARCH_KINDS as readonly string[]).includes(search.get('arch') ?? '') ? search.get('arch') as ArchKind : 'main-direct'
  const size = Number(search.get('n')) || 1024
  const config: ArchConfig = { size, preset: 'S1', preAdvanceSteps: 200, params: createDefaultParams() }
  const root = document.querySelector<HTMLDivElement>('#app')!
  root.innerHTML = `
    <section style="padding:12px 18px;font:14px system-ui;color:#dfe6f3;background:#0b0d12;min-height:100vh;box-sizing:border-box">
      <div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap;margin-bottom:10px">
        <strong>${kind} · ${size}²</strong>
        ${ARCH_KINDS.map(k => `<a style="color:#9cb8ff" href="?arch=${k}&n=${size}">${k}</a>`).join(' ')}
        <button id="toggle" disabled>Preparing…</button>
        <output id="rates">—</output>
      </div>
      <canvas id="sim" style="width:min(88vmin,900px);aspect-ratio:1;image-rendering:pixelated;background:#08090c;touch-action:none"></canvas>
    </section>`
  const canvas = root.querySelector<HTMLCanvasElement>('#sim')!
  const toggle = root.querySelector<HTMLButtonElement>('#toggle')!
  const rates = root.querySelector<HTMLOutputElement>('#rates')!
  canvas.width = size
  canvas.height = size

  const arch: Architecture = createArchitecture(kind, config, canvas)
  const recent: DrawRecord[] = []
  arch.onDraw = record => {
    recent.push(record)
    const cutoff = record.tEnd - 1000
    while (recent.length > 0 && recent[0].tEnd < cutoff) recent.shift()
  }
  let seq = 0
  let running = false
  const handlerDelays: number[] = []
  const paint = (event: PointerEvent) => {
    handlerDelays.push(performance.now() - event.timeStamp)
    const cell = screenToGridCell(size, canvas.clientWidth, event.offsetX, event.offsetY)
    seq += 1
    arch.paint({ seq, layer: 'B', x: cell.x, y: cell.y, radius: Math.max(2, Math.round(size / 64)), value: 1 })
  }
  canvas.onpointerdown = event => { canvas.setPointerCapture(event.pointerId); paint(event) }
  canvas.onpointermove = event => { if (event.buttons & 1) paint(event) }

  await arch.ready
  toggle.disabled = false
  toggle.textContent = 'Start'
  toggle.onclick = async () => {
    if (running) {
      running = false
      toggle.textContent = 'Start'
      const records = await arch.stop()
      Object.assign(window as unknown as Record<string, unknown>, { __archLast: records })
    } else {
      running = true
      toggle.textContent = 'Stop'
      arch.start()
    }
  }
  setInterval(() => {
    if (recent.length < 2) { rates.textContent = running ? 'warming up…' : '—'; return }
    const first = recent[0]
    const last = recent[recent.length - 1]
    const span = (last.tEnd - first.tEnd) / 1000
    const fps = (recent.length - 1) / span
    const sps = ((last.chunk - first.chunk) * 2) / span
    rates.textContent = `${sps.toFixed(1)} SPS · ${fps.toFixed(1)} draws/s · seq ${last.drawnSeq}/${seq}`
  }, 500)
  Object.assign(window as unknown as Record<string, unknown>, { __arch: { arch, kind, size, handlerDelays, recent } })
}
