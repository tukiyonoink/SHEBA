import type { NiceSkill } from '../../data/atlasTypes'
import type { EquipSummary } from '../../data/slim'
import { type AddDefaults, DEFAULT_ADD } from '../../state/store'
import type { CeSpec, Effect, McSpec } from '../types'
import { isRelevantEffect } from './effects'
import { skillEffects, toSkillSpec } from './skills'

export const CE_COST: Record<number, number> = { 5: 12, 4: 9, 3: 5, 2: 3, 1: 1 }
/**
 * 礼装の 1 回の限界突破で上がるレベル上限（★1〜3 は 10、★4 は 15、★5 は 20）。
 * 4 回で最大レベル（lvMax）になるので、凸数 n の上限は lvMax - (4 - n) × これ
 */

export function ceLimitStep(e: EquipSummary): number {
  return e.rarity >= 5 ? 20 : e.rarity === 4 ? 15 : 10
}
/** 凸数ごとのレベル上限。レベルが 1 固定（lvMax 1）の礼装は凸の概念が無いので undefined */

export function ceLevelCaps(e: EquipSummary): number[] | undefined {
  const max = e.lvMax ?? e.atkGrowth?.length
  if (!max || max <= 1) return undefined
  const step = ceLimitStep(e)
  return [0, 1, 2, 3, 4].map((n) => max - (4 - n) * step)
}
/** レベル上限から凸数を出す（表に無い上限なら undefined） */

export function ceLimitFromCap(e: EquipSummary, cap: number): number | undefined {
  const i = ceLevelCaps(e)?.indexOf(cap)
  return i === undefined || i < 0 ? undefined : i
}
/** このレベルなら限凸しかありえないか（3 凸の上限を超えている） */

export function ceLevelNeedsMlb(e: EquipSummary, level: number): boolean {
  const caps = ceLevelCaps(e)
  return !!caps && level > caps[3]
}
/** このレベルにするのに最低限必要な凸数 */

export function ceLimitForLevel(e: EquipSummary, level: number): number {
  const caps = ceLevelCaps(e)
  if (!caps) return 0
  const i = caps.findIndex((c) => level <= c)
  return i < 0 ? 4 : i
}
/**
 * 新しく登録するときの凸数とレベル。★4・★5（と★1〜3 のイベント礼装）は ceHigh（既定：未凸の最大レベル）、
 * それ以外の★1〜3 は ceLow（既定：限凸の Lv1）
 */

export function defaultCeState(e: EquipSummary, d: AddDefaults = DEFAULT_ADD): { limit: number; level: number}  {
  const caps = ceLevelCaps(e)
  if (!caps) return { limit: 0, level: 1 }
  const c = e.rarity <= 3 && !e.event ? d.ceLow : d.ceHigh
  const limit = c.mlb ? 4 : 0
  return { limit, level: c.level === 'max' ? caps[limit] : 1 }
}
/** レベルが未設定の（古い）登録の既定のレベル（限凸は最大レベル、未凸は Lv1） */

export function defaultCeLevel(e: EquipSummary, mlb: boolean): number {
  return mlb ? (e.lvMax ?? e.atkGrowth?.length ?? 1) : 1
}
/** 礼装のレベルでの ATK。表が無ければ（古いキャッシュ）凸済みは最大、未凸は Lv1 の値 */

export function ceAtk(e: EquipSummary, mlb: boolean, level?: number): number {
  const g = e.atkGrowth
  if (!g?.length) return mlb ? e.atkMax : e.atkBase
  const lv = Math.min(Math.max(Math.round(level ?? defaultCeLevel(e, mlb)), 1), g.length)
  return g[lv - 1]
}
/** 礼装のレベルでの HP（ATK と同じ伸び方として出す） */
export function ceHp(e: EquipSummary, mlb: boolean, level?: number): number {
  const base = e.hpBase ?? 0
  const max = e.hpMax ?? base
  if (e.atkMax === e.atkBase) return mlb ? max : base
  return Math.floor(base + ((max - base) * (ceAtk(e, mlb, level) - e.atkBase)) / (e.atkMax - e.atkBase))
}
/** 礼装のスキルは凸状態（condLimitCount）ごとに別スキルなので、該当するものを選ぶ */

export function buildCe(e: EquipSummary, mlb: boolean, level?: number): CeSpec {
  const limit = mlb ? 4 : 0
  // 同じ番号でも、働くクエスト（イベント）が違う効果（『〇〇』限定・『復刻版:〇〇』限定）は別々に残す
  const byNum = new Map<string, NiceSkill>()
  for (const s of e.skills) {
    if ((s.condLimitCount ?? 0) > limit) continue
    const quests = s.functions.flatMap((f) => (f.funcquestTvals ?? []).map((t) => t.id)).join(',')
    const key = `${s.num}:${quests}`
    const cur = byNum.get(key)
    if (!cur || (s.condLimitCount ?? 0) > (cur.condLimitCount ?? 0) || s.priority > cur.priority) byNum.set(key, s)
  }
  const effects: Effect[] = []
  for (const s of byNum.values()) effects.push(...skillEffects(s, 1).map((x): Effect => (x.kind === 'buff' ? { ...x, passive: { kind: 'ce', icon: e.face } } : x)))
  const atk = ceAtk(e, mlb, level)
  return {
    key: `ce:${e.id}:${mlb ? 'mlb' : 'nlb'}:${atk}`,
    equipId: e.id,
    name: e.name,
    face: e.face,
    atk,
    hp: ceHp(e, mlb, level),
    cost: e.cost ?? CE_COST[e.rarity] ?? 12,
    mlb,
    effects,
    relevant: effects.some(isRelevantEffect),
  }
}
export function buildMc(mc: { id: number; name: string; icon?: string; skills: NiceSkill[]} , level: number): McSpec {
  const skillLv = Math.min(Math.max(level, 1), 10)
  return {
    key: `mc:${mc.id}`,
    mcId: mc.id,
    name: mc.name,
    icon: mc.icon,
    level,
    skills: [...mc.skills]
      .sort((a, b) => a.num - b.num)
      .map((s, i) => toSkillSpec('mc', i, s, skillLv)),
  }
}
