// 既定の登録：データを読み込んだあとに、まだ足したことのないものを状態に加える。
// - マスター礼装をすべてレベル 1 で
// 一度足した ID は seededMcs に残すので、利用者が解除したものは戻さない。
import { useEffect } from 'react'
import type { BasicServant } from './data/atlasTypes'
import { getMysticCodes } from './data/atlas'
import type { AppState } from './store'

/** 新しく登録するときの宝具レベル（★1〜3 の恒常・フレポは宝具 5） */
export const isDefaultOwned = (b: BasicServant | undefined) => !!b?.pool && b.rarity >= 1 && b.rarity <= 3
export const defaultNpLevel = (b: BasicServant | undefined) => (isDefaultOwned(b) ? 5 : 1)

export function seedMcs(s: AppState, mcIds: number[]): AppState {
  const done = new Set(s.seededMcs ?? [])
  const add = mcIds.filter((id) => !done.has(id))
  if (!add.length) return s
  const have = new Set(s.mcs.map((m) => m.mcId))
  return {
    ...s,
    mcs: [...s.mcs, ...add.filter((id) => !have.has(id)).map((mcId) => ({ mcId, level: 1 }))],
    seededMcs: [...done, ...add],
  }
}

export function useSeedDefaults(update: (fn: (s: AppState) => AppState) => void) {
  useEffect(() => {
    let live = true
    getMysticCodes()
      .then((m) => live && update((s) => seedMcs(s, m.map((x) => x.id))))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [update])
}
