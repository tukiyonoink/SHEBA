// 全件探索の再開：調べ終えた編成と見つかった解を IndexedDB に保存する（入力の署名ごと）。
import { del, get, set } from 'idb-keyval'
import type { SearchInput, Solution } from './engine/search'

export interface SavedSearch {
  signature: string
  done: string[]
  solutions: Solution[]
  elapsedMs: number
  savedAt: number
}

const KEY = (sig: string) => `sheba:search-resume:${sig}`

/** 探索の入力から署名を作る（入力が変わったら再開しない）。時間・並列数・探索木の設定は含めない */
export function searchSignature(input: SearchInput): string {
  const { exhaustiveLimitMs: _a, timeLimitMs: _b, trace: _c, extraOnly: _e, ...settings } = input.settings 
  const text = JSON.stringify({ q: input.quest, o: input.owned, s: input.supports, c: input.ces, sc: input.supportCes, m: input.mcs, st: settings })
  let h1 = 2166136261
  let h2 = 5381
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 16777619)
    h2 = Math.imul(h2, 33) ^ c
  }
  return `${(h1 >>> 0).toString(36)}-${(h2 >>> 0).toString(36)}-${text.length.toString(36)}`
}

export async function loadSaved(sig: string): Promise<SavedSearch | undefined> {
  try {
    const v = await get<SavedSearch>(KEY(sig))
    return v && v.signature === sig ? v : undefined
  } catch {
    return undefined
  }
}

export async function saveSearch(v: SavedSearch): Promise<void> {
  try {
    await set(KEY(v.signature), v)
  } catch {
    // 容量不足などは無視（再開できないだけ）
  }
}

export async function clearSaved(sig: string): Promise<void> {
  try {
    await del(KEY(sig))
  } catch {
    // 無視
  }
}

const LAST = 'sheba:search-resume:last'
export interface LastSaved {
  signature: string
  doneCount: number
  found: number
  savedAt: number
}
export async function loadLast(): Promise<LastSaved | undefined> {
  try {
    return await get<LastSaved>(LAST)
  } catch {
    return undefined
  }
}
export async function saveLast(v: LastSaved | null): Promise<void> {
  try {
    if (v) await set(LAST, v)
    else await del(LAST)
  } catch {
    // 無視
  }
}
