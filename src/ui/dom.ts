export type AppShell = {
  root: HTMLDivElement
  missionControl: HTMLDivElement
  controls: HTMLDivElement
  canvas: HTMLCanvasElement
  chartA: HTMLDivElement
  canvasHud: HTMLDivElement
}

export function createAppShell(root: HTMLDivElement): AppShell {
  root.innerHTML = `
    <div class="app-shell">
      <header class="mission-control" data-role="mission-control"></header>
      <main class="workspace">
        <section class="stage">
          <div class="canvas-wrap">
            <canvas width="512" height="512"></canvas>
            <div class="canvas-hud" data-role="canvas-hud"></div>
          </div>
          <div class="charts">
            <div id="chart-a" data-chart-panel="active"></div>
          </div>
        </section>
        <aside class="inspector" data-role="controls"></aside>
      </main>
    </div>
  `

  return {
    root,
    missionControl: root.querySelector<HTMLDivElement>('[data-role="mission-control"]')!,
    controls: root.querySelector<HTMLDivElement>('[data-role="controls"]')!,
    canvas: root.querySelector<HTMLCanvasElement>('canvas')!,
    chartA: root.querySelector<HTMLDivElement>('#chart-a')!,
    canvasHud: root.querySelector<HTMLDivElement>('[data-role="canvas-hud"]')!,
  }
}
