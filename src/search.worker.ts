// 探索は重いので Web Worker で実行し、見つかった結果を順次メインスレッドに送る。
import { searchParties } from './engine/search'
import type { NearMiss, SearchInput, SearchProgress, Solution, Suggestion } from './engine/search'
import type { TraceBatch } from './engine/trace'

export type WorkerMessage = { type: 'progress'; progress: SearchProgress } | { type: 'solution'; solution: Solution } | { type: 'suggestion'; suggestion: Suggestion } | { type: 'near'; near: NearMiss['near'] } | { type: 'checkpoint'; key: string } | { type: 'trace'; batch: TraceBatch } | { type: 'error'; message: string }

self.onmessage = (ev: MessageEvent<SearchInput>) => {
  try {
    const input = ev.data
    // 探索木の記録（デバッグ）は、Worker の中で送り先を付ける（関数はメインスレッドから渡せない）
    if (input.settings.trace) input.onTrace = (batch) => postMessage({ type: 'trace', batch } satisfies WorkerMessage)
    for (const r of searchParties(input)) {
      if ('checkpoint' in r) postMessage({ type: 'checkpoint', key: r.checkpoint } satisfies WorkerMessage)
      else if ('changes' in r) postMessage({ type: 'suggestion', suggestion: r } satisfies WorkerMessage)
      else if ('near' in r) postMessage({ type: 'near', near: r.near } satisfies WorkerMessage)
      else if ('plan' in r) postMessage({ type: 'solution', solution: r } satisfies WorkerMessage)
      else postMessage({ type: 'progress', progress: r } satisfies WorkerMessage)
    }
  } catch (e) {
    postMessage({ type: 'error', message: e instanceof Error ? e.message : String(e) } satisfies WorkerMessage)
  }
}
