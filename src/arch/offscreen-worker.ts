import { createRenderer } from '../ui/renderers'
import { browserEnv } from './env'
import { createOffscreenHost } from './offscreen-host'
import type { FromOffscreenWorker, ToOffscreenWorker } from './types'

const scope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<ToOffscreenWorker>) => void) | null
  postMessage: (message: FromOffscreenWorker) => void
}
const handle = createOffscreenHost(message => scope.postMessage(message), browserEnv(), canvas => {
  const renderer = createRenderer('R1')
  return frame => renderer.draw(canvas as OffscreenCanvas, frame)
})
scope.onmessage = event => {
  try {
    handle(event.data)
  } catch (error) {
    scope.postMessage({ kind: 'error', error: String(error) })
  }
}
