import { browserEnv } from './env'
import { createTransferHost } from './transfer-host'
import type { FromTransferWorker, ToTransferWorker } from './types'

// A small explicit surface avoids mixing DOM and WebWorker global type libraries.
const scope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<ToTransferWorker>) => void) | null
  postMessage: (message: FromTransferWorker, transfer: Transferable[]) => void
}
const handle = createTransferHost((message, transfer) => scope.postMessage(message, transfer ?? []), browserEnv())
scope.onmessage = event => {
  try {
    handle(event.data)
  } catch (error) {
    scope.postMessage({ kind: 'error', error: String(error) }, [])
  }
}
