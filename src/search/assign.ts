/**
 * wave ごとの宝具担当の組み合わせ（宝具回数の少ない順）。
 * 自爆・退避・オーダーチェンジ・控えの自動投入で前衛が変わるので、wave ごとに FrontState を進めながら決める。
 * swap は「その wave の頭にオーダーチェンジする」指定。ubOk(actor, wave, state) は上限チェック。
 */
/** wave ごとの宝具担当。宝具を撃たない wave は空にして、通常カードで攻撃する騎を cards に持つ */

import { FRONT_SIZE } from '../engine/battleTypes'
import { type FrontState, applySwap, stepNps, initialFront } from '../engine/front'
import { type UnitSpec, groupEnd } from '../engine/types'
import { canDamage } from './bounds'
import { permutations } from './plan'
import type { SearchInput } from './types'

export type NpAssign = number[][] & { cards?: (number | null)[]} 
export interface SLeave {
  /** スキルを使うターン（0 始まり）と、使う騎 */
  useWave: number
  actor: number
  slot: number
  /** 外れるターンと、外れる騎 */
  dueWave: number
  unit: number
  mode: 'death' | 'retreat'
  cond?: 'attack' | 'np'
  /** 対象を選ぶスキル（アスカラポス S3）の対象 */
  target?: number
  /** 任意効果を発動する（水着リリス S3） */
  choose?: boolean
}
export function npAssignments(
  party: UnitSpec[],
  input: SearchInput,
  swap: { wave: number; out: number; inn: number } | null,
  ubOk: (actor: number, wave: number, st: FrontState) => boolean,
  /** その騎が（最良の支援があっても）その wave を宝具で倒せる見込みがあるか。無ければ宝具担当に選ばない */
  possible: (unit: UnitSpec, wave: number) => boolean = () => true,
  /** 返す組み合わせの数の上限（全件探索では無制限） */
  limit = 200,
  /** 宝具を撃たずに通常カード 3 枚＋Extra Attack で、その騎がその wave を倒せる見込みがあるか（無ければ宝具なしの wave にしない） */
  cardOk?: (actor: number, wave: number, st: FrontState) => boolean,
  /** そのターンのスキルで、ターンの終わりに外れる騎（クロエ S2・ハベトロット S3 など） */
  sleaves: SLeave[] = [],
  /** 最後まで前衛に出ない騎がいる並びは捨てる（少人数の編成と同じ結果になるため） */
  requireAll = false
): NpAssign[] {
  const waves = input.quest.waves
  const out: NpAssign[] = []
  /** これまでの wave で前衛にいた騎の延べ回数（requireAll 用） */
  const everFront = new Array<number>(party.length).fill(0)
  /** wave ごとの通常カード担当（宝具を撃つ wave は null） */
  const cardsAcc: (number | null)[] = []
  const rec = (w: number, st: FrontState, acc: number[][]) => {
    if (out.length > limit) return
    if (w === waves.length) {
      if (requireAll && everFront.some((n) => n === 0)) return
      const o: NpAssign = acc.map((x) => [...x])
      if (cardsAcc.some((c) => c !== null)) o.cards = [...cardsAcc]
      out.push(o)
      return
    }
    const cur = swap && swap.wave === w ? applySwap(st, swap.out, swap.inn) : st
    // オダチェンで下げる騎も、そのターンの前半（入れ替え前）は前衛にいたので、前衛に出たものとして数える
    const entered = [...new Set([...st.front, ...cur.front])]
    for (const i of entered) everFront[i]++
    try {
      // スキルを使う騎は使うターンに、外れる騎は外れるターンに、前衛にいる必要がある
      if (sleaves.some((x) => (x.useWave === w && !cur.front.includes(x.actor)) || (x.dueWave === w && !cur.front.includes(x.unit)))) return
      const lv = sleaves.filter((x) => x.dueWave === w)
      const stepW = (s0: FrontState, perm: number[], card: number | null = null) => stepNps(party, s0, perm, lv, card)
      // 宝具を撃ったときだけ外れる（水着リリス）・攻撃したときだけ外れる（マンドリカルド）ものは、その騎が撃つ組だけ
      const permOk = (perm: number[], card: number | null) => lv.every((x) => (x.cond === 'np' ? perm.includes(x.unit) : x.cond === 'attack' ? perm.includes(x.unit) || card === x.unit : true))
      const dmg = cur.front.filter((i) => canDamage(party[i]) && possible(party[i], w))
      // この wave の前に宝具を撃っていれば、変身した後の宝具になる
      const npNow = (i: number) => (!party[i].np.damaging && party[i].transform && acc.some((o) => o.includes(i)) ? party[i].transform!.np : party[i].np)
      const gEnd = groupEnd(input.quest, w)
      if (gEnd > w) {
        // 複数ターンで戦う区間：区間を通して同じ担当（撃てるターンに撃つ）。誰が撃つかだけを決める
        for (let k = 1; k <= Math.min(Math.max(input.settings.maxNpPerWave, FRONT_SIZE), dmg.length); k++) {
          for (const perm of permutations(dmg, k)) {
            let s = cur
            for (let x = w; x <= gEnd; x++) {
              acc.push(perm)
              cardsAcc.push(null)
              s = stepW(s, perm)
            }
            rec(gEnd + 1, s, acc)
            for (let x = w; x <= gEnd; x++) {
              acc.pop()
              cardsAcc.pop()
            }
          }
        }
        return
      }
      for (let k = 1; k <= Math.min(input.settings.maxNpPerWave, dmg.length); k++) {
        for (const perm of permutations(dmg, k)) {
          if (!permOk(perm, null)) continue
          // 変身の宝具だけでは敵を倒せない
          if (!perm.some((i) => npNow(i).damaging) && !input.settings.allowPunch) continue
          const aoe = perm.some((i) => npNow(i).aoe)
          if (!aoe && !input.settings.allowPunch && perm.length < waves[w].length) continue
          if (k === 1 && !ubOk(perm[0], w, cur)) continue
          acc.push(perm)
          cardsAcc.push(null)
          rec(w + 1, stepW(cur, perm), acc)
          acc.pop()
          cardsAcc.pop()
        }
      }
      // 宝具を撃たない wave（通常カード 3 枚＋Extra Attack で倒す）
      if (cardOk)
        for (const a of cur.front) {
          if (!cardOk(a, w, cur)) continue
          if (!permOk([], a)) continue
          acc.push([])
          cardsAcc.push(a)
          rec(w + 1, stepW(cur, [], a), acc)
          acc.pop()
          cardsAcc.pop()
        }
    } finally {
      for (const i of entered) everFront[i]--
    }
  }
  rec(0, initialFront(party.length), [])
  const count = (a: number[][]) => a.reduce((s, x) => s + x.length, 0)
  // 宝具回数が少ない順、次に担当者が少ない順（同じ人が撃ち続ける方が単純）
  out.sort((a, b) => count(a) - count(b) || new Set(a.flat()).size - new Set(b.flat()).size)
  return out
}
