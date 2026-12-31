import type { CeSpec, Effect, BuffEffect } from '../engine/types'
import { isGaugeEffect, isDamageBuff } from './bounds'

/** 礼装プールから、上限チェック用に「ATK 最大・各効果の最大値」を合成した仮想礼装を作る */

export function makeVirtualCe(pool: CeSpec[]): CeSpec {
  const best = new Map<string, Effect>()
  let atk = 0
  for (const ce of pool) {
    atk = Math.max(atk, ce.atk)
    for (const e of ce.effects) {
      if (!(isDamageBuff(e) || isGaugeEffect(e))) continue
      const key = e.kind === 'buff' ? `${e.buffType}:${e.cond.self.join(',')}` : e.kind
      const cur = best.get(key)
      const val = (e as BuffEffect).value ?? 0
      if (!cur || ((cur as BuffEffect).value ?? 0) < val) best.set(key, e)
    }
  }
  // 仮想礼装は条件を無視して最大値を与える（上限なので楽観的でよい）
  const effects: Effect[] = []
  for (const e of best.values()) {
    if (e.kind === 'buff') effects.push({ ...e, target: 'self', cond: { ...e.cond, holder: [] } })
    else if (e.kind === 'gainNp') effects.push({ ...e, target: 'self' })
  }
  return { key: 'virtual', equipId: 0, name: 'virtual', atk, cost: 0, mlb: true, effects, relevant: true }
}
/** 仮想礼装の ATK の上限（実在する礼装の最大は 2400 程度） */

export const VIRTUAL_ATK = 2400
/** 仮想礼装の開始時 NP の上限（100%） */

export const VIRTUAL_NP = 10000
/** 仮想礼装（ATK と開始時 NP だけを持つ。効果は戦闘と無関係＝自由） */

export function virtualCeSpec(kind: 'atk' | 'np' | 'both', atk: number, np: number): CeSpec {
  const parts = [kind !== 'np' ? `ATK ${atk} 以上` : '', kind !== 'atk' ? `開始時 NP ${np / 100}%` : ''].filter(Boolean)
  return {
    key: `v:${kind}:${atk}:${np}`,
    equipId: 0,
    name: `仮想礼装（${parts.join('・')}・効果は自由）`,
    atk,
    cost: 0,
    mlb: true,
    effects: kind === 'atk' ? [] : [{ kind: 'gainNp', target: 'self', value: np, rate: 1000, targetTraits: [] }],
    relevant: true,
    virtual: kind,
  }
}
export const VIRTUAL_KINDS: ('atk' | 'np' | 'both')[] = ['atk', 'np', 'both']
export const startNpOf = (c: CeSpec) => c.effects.reduce((n, e) => (e.kind === 'gainNp' && e.target !== 'enemy' && e.target !== 'enemyAll' && e.rate >= 1000 ? n + e.value : n), 0)
/** 礼装 y が x の上位互換（ATK・各効果が同じか上、コストが同じか低い。完全に同じ性能なら先の 1 つだけ残す） */

export function ceDominates(y: CeSpec, x: CeSpec): boolean {
  if (y.atk < x.atk || (y.cost ?? 0) > (x.cost ?? 0)) return false
  // 装備する騎やクエストで働かないことがある効果を持つ礼装は、上位互換とみなさない
  if (y.effects.some((e) => e.act || e.quest)) return false
  const key = (e: Effect) => (e.kind === 'buff' ? `b:${e.buffType}:${e.target}:${e.cond.self.join(',')}:${e.cond.holder.join(',')}` : `${e.kind}:${(e as { target?: string }).target ?? ''}`)
  const val = (e: Effect) => (e as { value?: number }).value ?? 0
  const ym = new Map<string, number>()
  for (const e of y.effects) ym.set(key(e), Math.max(ym.get(key(e)) ?? 0, val(e)))
  let strict = y.atk > x.atk || (y.cost ?? 0) < (x.cost ?? 0)
  for (const e of x.effects) {
    const v = ym.get(key(e))
    if (v === undefined || v < val(e)) return false
    if (v > val(e)) strict = true
  }
  if (y.effects.length > x.effects.length) strict = true
  return strict || y.key < x.key
}
