// 既定の登録：データを読み込んだあとに、まだ足したことのないものを状態に加える。
// - マスター礼装をすべてレベル 1 で
// 一度足した ID は seededMcs に残すので、利用者が解除したものは戻さない。
import { useEffect } from 'react'
import type { BasicServant } from './data/atlasTypes'
import { getMysticCodes } from './data/atlas'
import { DEFAULT_ADD } from './store'
import type { AddDefaults, AppState } from './store'

/** 新しく登録するときの宝具レベル（既定：巡霊の祝祭の対象と★1〜3 の恒常・フレポは 5、ほかは 1） */
export function defaultNpLevel(b: BasicServant | undefined, d: AddDefaults = DEFAULT_ADD): number {
  if (!b) return 1
  if (b.junrei) return d.npJunrei
  if (b.rarity >= 5) return d.np5
  if (b.rarity === 4) return d.np4
  return b.rarity >= 1 && (b.fp || b.pool) ? d.npLow : 1
}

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
