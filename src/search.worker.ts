// 探索は重いので Web Worker で実行し、見つかった結果を順次メインスレッドに送る。
import { searchParties } from './engine/search'
import type { SearchInput, SearchProgress, Solution } from './engine/search'

export type WorkerMessage = { type: 'progress'; progress: SearchProgress } | { type: 'solution'; solution: Solution } | { type: 'error'; message: string }

self.onmessage = (ev: MessageEvent<SearchInput>) => {
  try {
    for (const r of searchParties(ev.data)) {
      if ('plan' in r) postMessage({ type: 'solution', solution: r } satisfies WorkerMessage)
      else postMessage({ type: 'progress', progress: r } satisfies WorkerMessage)
    }
  } catch (e) {
    postMessage({ type: 'error', message: e instanceof Error ? e.message : String(e) } satisfies WorkerMessage)
  }
}
