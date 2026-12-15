// 宝具の割り当てを決めるときの「誰が前衛にいるか」の追跡。
// 自爆（宝具の直後に倒れる）・退避・オーダーチェンジ・控えの自動投入を、戦闘シミュレータ（battle.ts）と同じ規則で数える。
import { FRONT_SIZE } from './battle'
import type { UnitSpec } from './types'

export interface FrontState {
  /** 前衛の units index（左から） */
  front: number[]
  dead: boolean[]
  /** 宝具を撃った回数 */
  uses: number[]
  /** 前衛から外れた騎（自爆・オーダーチェンジ・退避）。上限チェックで、それまでに使ったスキルの分を見込むために持つ */
  gone: number[]
}

export function initialFront(count: number): FrontState {
  return {
    front: Array.from({ length: Math.min(FRONT_SIZE, count) }, (_, i) => i),
    dead: Array(count).fill(false),
    uses: Array(count).fill(0),
    gone: [],
  }
}

export interface NpLeave {
  mode: 'death' | 'retreat'
  /** 自分が外れるか、自分以外の先頭が外れるか */
  target: 'self' | 'other'
  /** 2 回目以降の使用でだけ外れる（蛇女房） */
  second: boolean
}

/** 宝具を撃った直後に自分（または他の前衛）が外れる宝具か */
export function npLeaveOf(u: UnitSpec): NpLeave | null {
  for (const e of u.np.effectsByOc[0] ?? []) {
    if (e.kind !== 'leave' || e.timing !== 'immediate' || (e.mode !== 'death' && e.mode !== 'retreat')) continue
    if (e.target === 'self' || e.target === 'ptFirstOther')
      return { mode: e.mode, target: e.target === 'self' ? 'self' : 'other', second: e.targetTraits.length > 0 }
  }
  return null
}

export interface SkillLeave {
  slot: number
  mode: 'death' | 'retreat'
}

/** 使うと、そのターンの終わりに自分が外れるスキル（クロエ S2 の退避・ハベトロット S3 の自爆など） */
export function skillLeavesOf(u: UnitSpec): SkillLeave[] {
  const out: SkillLeave[] = []
  u.skills.forEach((sk, slot) => {
    for (const e of sk.effects) {
      if (e.kind !== 'leave' || e.target !== 'self' || e.timing !== 'turnEnd' || e.turns > 1) continue
      if (e.mode === 'death' || e.mode === 'retreat') {
        out.push({ slot, mode: e.mode })
        break
      }
    }
  })
  return out
}

/** 宝具・スキルのどちらかで外れる手段があるか */
export function leaverOf(u: UnitSpec): boolean {
  return !!npLeaveOf(u) || skillLeavesOf(u).length > 0
}

function nextSub(units: UnitSpec[], st: FrontState): number | undefined {
  for (let i = FRONT_SIZE; i < units.length; i++) if (!st.dead[i] && !st.front.includes(i)) return i
  for (let i = 0; i < Math.min(FRONT_SIZE, units.length); i++)
    if (!st.dead[i] && !st.front.includes(i)) return i
  return undefined
}

function cloneState(st: FrontState): FrontState {
  return { front: [...st.front], dead: [...st.dead], uses: [...st.uses], gone: [...st.gone] }
}

/** オーダーチェンジ：前衛の out と控えの inn を入れ替える */
export function applySwap(st: FrontState, out: number, inn: number): FrontState {
  const n = cloneState(st)
  const pos = n.front.indexOf(out)
  if (pos >= 0) n.front[pos] = inn
  if (!n.gone.includes(out)) n.gone.push(out)
  return n
}

/** 1 wave 分の宝具（perm の順）を撃ったあとの状態。ターンの終わりに控えが空いた枠へ入る */
export function stepNps(units: UnitSpec[], st: FrontState, perm: number[], skillLeavers: { unit: number; mode: 'death' | 'retreat' }[] = []): FrontState {
  const n = cloneState(st)
  const holes: number[] = []
  for (const a of perm) {
    n.uses[a]++
    const rule = npLeaveOf(units[a])
    if (!rule || (rule.second && n.uses[a] < 2)) continue
    const victim = rule.target === 'self' ? a : n.front.find((i) => i !== a)
    if (victim === undefined) continue
    const pos = n.front.indexOf(victim)
    if (pos < 0) continue
    if (rule.mode === 'retreat') {
      const sub = nextSub(units, n)
      if (sub === undefined) continue
      n.front[pos] = sub
    } else {
      n.dead[victim] = true
      n.front.splice(pos, 1)
      holes.push(pos)
    }
    if (!n.gone.includes(victim)) n.gone.push(victim)
  }
  // ターン終了時に外れる予定のスキル（使った順）。宝具の自爆のあとに処理する（battle.ts の endTurn と同じ）
  for (const { unit, mode } of skillLeavers) {
    const pos = n.front.indexOf(unit)
    if (pos < 0) continue
    if (mode === 'retreat') {
      const sub = nextSub(units, n)
      if (sub === undefined) continue
      n.front[pos] = sub
    } else {
      n.dead[unit] = true
      n.front.splice(pos, 1)
      holes.push(pos)
    }
    if (!n.gone.includes(unit)) n.gone.push(unit)
  }
  holes.sort((x, y) => x - y)
  for (const pos of holes) {
    const sub = nextSub(units, n)
    if (sub === undefined) break
    n.front.splice(Math.min(pos, n.front.length), 0, sub)
  }
  return n
}
