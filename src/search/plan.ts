import { type SimResult, type Plan, type SkillUse, FRONT_SIZE } from '../engine/battleTypes'
import type { UnitSpec } from '../engine/types'
import type { SearchSettings } from './types'

/** 宝具担当の並びの説明（例: 「A / A+B / —」。宝具を撃たない wave は —） */
export function npLabel(units: UnitSpec[], npOrder: number[][]): string {
  return npOrder.map((o) => (o.length ? o.map((i) => units[i]?.name ?? '?').join('+') : '—')).join(' / ')
}
export function* combinations<T>(arr: T[], k: number, start = 0, acc: T[] = []): Generator<T[]> {
  if (acc.length === k) {
    yield [...acc]
    return
  }
  for (let i = start; i < arr.length; i++) {
    acc.push(arr[i])
    yield* combinations(arr, k, i + 1, acc)
    acc.pop()
  }
}
export function* permutations<T>(arr: T[], k: number): Generator<T[]> {
  if (k === 0) {
    yield []
    return
  }
  for (let i = 0; i < arr.length; i++) {
    const rest = arr.slice(0, i).concat(arr.slice(i + 1))
    for (const p of permutations(rest, k - 1)) yield [arr[i], ...p]
  }
}
export function skillKey(u: SkillUse) {
  return `${u.turn}:${u.actor}:${u.slot}:${u.target ?? ''}`
}
export function planSignature(p: Plan): string {
  const units = p.units.map((u, i) => `${u.key}|${p.ces[i]?.key ?? '-'}`)
  const uses = [...p.skillUses].map(skillKey).sort()
  const brave = (p.brave ?? []).map((b) => (b ? 1 : 0)).join('')
  const cards = (p.cards ?? []).map((c) => (c === null || c === undefined ? '-' : c)).join('')
  return `${units.join(',')}#${p.mc?.key ?? '-'}#${p.npOrder.map((o) => o.join('.')).join('/')}#${uses.join(',')}#${brave}#${cards}`
}
/** 編成コスト（サポートとその礼装は数えない。オーダーチェンジの控えは数える） */

export function planCost(p: Pick<Plan, 'units' | 'ces'>): number {
  let c = 0
  p.units.forEach((u, i) => {
    if (u.isSupport) return
    c += (u.cost ?? 0) + (p.ces[i]?.cost ?? 0)
  })
  return c
}
export function unitsCost(units: UnitSpec[]): number {
  let c = 0
  for (const u of units) if (!u.isSupport) c += u.cost ?? 0
  return c
}
export function costLimit(settings: SearchSettings): number {
  return settings.maxCost && settings.maxCost > 0 ? settings.maxCost : Infinity
}
/** その wave で攻撃する騎：宝具を撃つ騎、なければ（宝具を撃たない wave の）通常カードで攻撃する騎 */
export function actorsAt(p: Pick<Plan, 'npOrder' | 'cards'>, w: number): number[] {
  const o = p.npOrder[w] ?? []
  if (o.length) return o
  const c = p.cards?.[w]
  return c === null || c === undefined ? [] : [c]
}
/** 宝具・通常カードの攻撃を担当する騎（重複なし） */
export function allActors(p: Pick<Plan, 'npOrder' | 'cards'>): number[] {
  return [...new Set(p.npOrder.flatMap((_, w) => actorsAt(p, w)))]
}
export function cloneplan(p: Plan): Plan {
  return { ...p, ces: [...p.ces], skillUses: [...p.skillUses], npOrder: p.npOrder.map((o) => [...o]), ...(p.brave ? { brave: [...p.brave] } : {}), ...(p.cards ? { cards: [...p.cards] } : {}) }
}
/** 同じスキルを使う他のターンと CT が衝突しないか */
export function cooldownFree(uses: SkillUse[], actor: number | 'mc', slot: number, turn: number, cd: number): boolean {
  for (const u of uses) {
    if (u.actor !== actor || u.slot !== slot) continue
    if (Math.abs(u.turn - turn) < Math.max(cd, 1)) return false
  }
  return true
}
export function ocOf(plan: Plan): SkillUse | undefined {
  return plan.skillUses.find((u) => u.swapIn !== undefined)
}
/** t ターン目に、その騎がスキルを使える（前衛にいる）か。下がる騎はそのターンの入れ替え前まで、出る騎は入れ替え後から */
export function actorFrontAt(res: SimResult, i: number, t: number): boolean {
  const r = res.turns[t - 1]
  if (!r) return i < FRONT_SIZE
  return r.frontStart.includes(i) || r.frontAfter.includes(i)
}
/** t ターン目に actor がスキルを使うとき、target を対象にできるか */
export function canTarget(plan: Plan, res: SimResult, actor: number | 'mc', target: number, t: number): boolean {
  const r = res.turns[t - 1]
  if (!r) return target < FRONT_SIZE
  const oc = ocOf(plan)
  // 下がる騎が入れ替え前に使うスキルは、まだ入れ替わっていない前衛にしか使えない
  if (oc && actor === oc.target && t === oc.turn) return r.frontStart.includes(target)
  return r.frontAfter.includes(target)
}
/** 使い直せる最短の間隔（スキル再装填があれば 1 回だけ 1 短い。超えた分はシミュレータが「CT 中」で弾く） */

export const minCooldown = (sk: { cooldown: number; reload?: boolean }) => sk.cooldown - (sk.reload ? 1 : 0)
/** スキルを waves ターンのあいだに使える回数の上限 */

export const castsWithin = (cd: number, waves: number) => Math.floor((waves - 1) / Math.max(cd, 1)) + 1
