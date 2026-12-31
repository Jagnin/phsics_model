import { fit, type FitRequest } from './core/fit'
self.onmessage = (event: MessageEvent<FitRequest>) => {
  try {
    self.postMessage({ answer: fit(event.data) })
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : '无法找到可靠的候选值。' })
  }
}
