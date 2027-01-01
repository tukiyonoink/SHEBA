// 宝具威力ランキングのタブごとの条件（クエスト・味方・使うスキル・絞り込み）。
import type { SkillSel } from '../../calc/npRanking'
import type { EnemySpec } from '../../engine/types'
import { emptyServantFilter, type ServantFilter } from '../../data/effectSearch'
import type { QuestRef } from '../../state/store'
import type { Saved, SavedCe, SavedMember } from '../questCalc/saved'

/** 味方の枠（0・1 = 前衛、2〜4 = 控え）。ランキングする騎が前衛の 1 枠に入る */
export const HELPER_LABEL = ['前衛2', '前衛3', '控え1', '控え2', '控え3']

export interface RankTab {
  questRef?: QuestRef | null
  customWaves?: EnemySpec[][] | null
  wave: number
  target: number
  members: SavedMember[]
  /** サポート候補から入れた枠 */
  supports: number[]
  /** 味方ごと（uid）の使うスキル */
  sel: Record<string, SkillSel>
  mc: Saved['mc']
  mcSel: SkillSel
  /** ランキングする騎が使わないスキル枠（騎ごとの指定が無いとき） */
  selfOff: number[]
  /** 騎（svtId）ごとに変えた使い方 */
  self: Record<number, SkillSel>
  /** ランキングする騎に持たせる礼装 */
  ce: SavedCe | null
  rate?: number
  /** 並び順：狙った敵へのダメージ・全部の敵の合計 */
  sort: 'main' | 'total'
  filter: ServantFilter
}

export const newRankTab = (from?: RankTab): RankTab => ({
  questRef: from?.questRef,
  customWaves: from?.customWaves,
  wave: from?.wave ?? 0,
  target: from?.target ?? 0,
  members: [],
  supports: [],
  sel: {},
  mc: null,
  mcSel: {},
  selfOff: [],
  self: {},
  ce: null,
  sort: 'main',
  filter: emptyServantFilter,
})

export const RANK_KEY = 'sheba:ranking:tabs:v1'
export interface RankTabs {
  list: RankTab[]
  idx: number
}
export function loadRankTabs(): RankTabs {
  try {
    const raw = JSON.parse(localStorage.getItem(RANK_KEY) ?? 'null') as RankTabs | null
    if (raw?.list.length) return { list: raw.list, idx: Math.min(Math.max(0, raw.idx), raw.list.length - 1) }
  } catch {
    /* 壊れていたら初期値 */
  }
  return { list: [newRankTab()], idx: 0 }
}
