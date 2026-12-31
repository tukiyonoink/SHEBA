// 探索は重いので Web Worker で実行し、見つかった結果を順次メインスレッドに送る。
// ステップ実行（settings.stepMode）のときは、探索の区切り（StepEvent）で止まり、メインスレッドの `next` を受けて続きを進める。
import { searchParties } from './parties'
import { STEP_PHASES, type StepInfo } from './steps'
import { searchPartiesV2 } from './exhaustiveV2'
import type { SearchProgress, Solution, NearMiss, Suggestion, SearchInput } from './types'
import type { TraceBatch } from './trace'

export type WorkerMessage =
  | { type: 'progress'; progress: SearchProgress }
  | { type: 'solution'; solution: Solution }
  | { type: 'suggestion'; suggestion: Suggestion }
  | { type: 'near'; near: NearMiss['near'] }
  | { type: 'checkpoint'; key: string }
  | { type: 'trace'; batch: TraceBatch }
  /** ステップ実行で止まったところ。skipped = 今回の「進む」で通り過ぎた区切りの数 */
  | { type: 'step'; step: StepInfo; skipped: number }
  | { type: 'error'; message: string }

/** ステップ実行の進め方：step = 次の区切りまで、n = n 区切り進む、phase = 次のフェーズの最初の区切りまで、all = 最後（フェーズ「終了」）まで */
export type StepMode = 'step' | 'phase' | 'all' | number
export type WorkerCommand = { cmd: 'next'; mode: StepMode }

let gen: ReturnType<typeof searchParties> | ReturnType<typeof searchPartiesV2> | null = null
let lastPhase = 0

const advance = (mode: StepMode) => {
  if (!gen) return
  try {
    const startPhase = lastPhase
    let passed = 0
    for (;;) {
      const next = gen.next()
      if (next.done) {
        gen = null
        return
      }
      const r = next.value
      if ('stepInfo' in r) {
        passed++
        lastPhase = r.stepInfo.phase
        // 最後のフェーズ（終了）では、どの進め方でも止まる（完了すると画面側が Worker を止めるので、終了の区切りを見せるため）
        const stop = r.stepInfo.phase === STEP_PHASES.length || mode === 'step' || (typeof mode === 'number' && passed >= mode) || (mode === 'phase' && r.stepInfo.phase !== startPhase)
        if (stop) {
          postMessage({ type: 'step', step: r.stepInfo, skipped: passed - 1 } satisfies WorkerMessage)
          return
        }
      } else if ('checkpoint' in r) postMessage({ type: 'checkpoint', key: r.checkpoint } satisfies WorkerMessage)
      else if ('changes' in r) postMessage({ type: 'suggestion', suggestion: r } satisfies WorkerMessage)
      else if ('near' in r) postMessage({ type: 'near', near: r.near } satisfies WorkerMessage)
      else if ('plan' in r) postMessage({ type: 'solution', solution: r } satisfies WorkerMessage)
      else postMessage({ type: 'progress', progress: r } satisfies WorkerMessage)
    }
  } catch (e) {
    gen = null
    postMessage({ type: 'error', message: e instanceof Error ? e.message : String(e) } satisfies WorkerMessage)
  }
}

self.onmessage = (ev: MessageEvent<SearchInput | WorkerCommand>) => {
  const data = ev.data
  if ('cmd' in data) {
    advance(data.mode)
    return
  }
  const input = data
  // 探索木の記録（デバッグ）は、Worker の中で送り先を付ける（関数はメインスレッドから渡せない）
  if (input.settings.trace) input.onTrace = (batch) => postMessage({ type: 'trace', batch } satisfies WorkerMessage)
  gen = input.settings.exhaustiveV2 ? searchPartiesV2(input) : searchParties(input)
  lastPhase = 0
  // ステップ実行なら最初の区切りまで、そうでなければ最後まで
  advance(input.settings.stepMode ? 'step' : 'all')
}
