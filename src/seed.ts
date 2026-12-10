// 既定の登録：データを読み込んだあとに、まだ足したことのないものを状態に加える。
// - 普通の召喚で出る ★1〜3（ストーリー限定・期間限定・配布を除く）を所持サーヴァントに宝具 5 で
// - マスター礼装をすべてレベル 1 で
// 一度足した ID は seededSvts / seededMcs に残すので、利用者が解除したものは戻さない。
import { useEffect } from 'react'
import type { BasicServant } from './data/atlasTypes'
import { getBasicServants, getMysticCodes } from './data/atlas'
import type { AppState } from './store'
import { newServantEntry } from './store'

/** 既定で所持扱いにするサーヴァントか */
export const isDefaultOwned = (b: BasicServant | undefined) => !!b?.pool && b.rarity >= 1 && b.rarity <= 3

/** 新しく登録するときの宝具レベル */
export const defaultNpLevel = (b: BasicServant | undefined) => (isDefaultOwned(b) ? 5 : 1)

export function seedServants(s: AppState, basics: BasicServant[]): AppState {
  const done = new Set(s.seededSvts ?? [])
  const add = basics.filter((b) => isDefaultOwned(b) && !done.has(b.id))
  if (!add.length) return s
  const have = new Set(s.owned.map((e) => e.svtId))
  const ids = new Set(add.map((b) => b.id))
  return {
    ...s,
    // 登録済みのものは、宝具が初期値（1）のままなら 5 にする
    owned: [
      ...s.owned.map((e) => (ids.has(e.svtId) && e.npLevel === 1 ? { ...e, npLevel: 5 } : e)),
      ...add.filter((b) => !have.has(b.id)).map((b) => newServantEntry(b.id, false, 5, b.rarity)),
    ],
    seededSvts: [...done, ...ids],
  }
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
    getBasicServants()
      .then((b) => live && update((s) => seedServants(s, b)))
      .catch(() => {})
    getMysticCodes()
      .then((m) => live && update((s) => seedMcs(s, m.map((x) => x.id))))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [update])
}
