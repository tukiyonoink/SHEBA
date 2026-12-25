// ポップアップを閉じても消えない状態（ページを開いている間だけ覚える）。key が無ければ普通の useState。
import { useState } from 'react'
import type { Dispatch, SetStateAction } from 'react'

const kept = new Map<string, unknown>()

export function useKept<T>(key: string | undefined, initial: T): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => (key && kept.has(key) ? (kept.get(key) as T) : initial))
  const set: Dispatch<SetStateAction<T>> = (next) =>
    setValue((prev) => {
      const v = typeof next === 'function' ? (next as (p: T) => T)(prev) : next
      if (key) kept.set(key, v)
      return v
    })
  return [value, set]
}
