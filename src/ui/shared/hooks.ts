// データ読み込みのフック。
import { useEffect, useState } from 'react'
import { getBasicServants } from '../../data/atlas'

/** 非同期データ読み込み用の小さなフック */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]): { data?: T; error?: string; loading: boolean } {
  // 読み込みが終わった時の deps を覚え、今の deps と違えば読み込み中とする（前のデータは残す）
  const [state, setState] = useState<{ data?: T; error?: string; deps?: unknown[] }>({})
  useEffect(() => {
    let alive = true
    fn()
      .then((data) => alive && setState({ data, deps }))
      .catch((e: unknown) => alive && setState({ error: e instanceof Error ? e.message : String(e), deps }))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  const loading = !state.deps || state.deps.length !== deps.length || deps.some((d, i) => !Object.is(d, state.deps![i]))
  return { data: state.data, error: state.error, loading }
}

export function useBasicServants() {
  return useAsync(getBasicServants, [])
}
