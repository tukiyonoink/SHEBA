// 宝具威力ランキングのタブごとの条件（クエスト・味方・使うスキル・絞り込み）。
import type { ExtraCards, SkillSel } from '../../calc/npRanking'
import type { EnemySpec } from '../../engine/types'
import { emptyServantFilter, type ServantFilter } from '../../data/effectSearch'
import { DEFAULT_ADD, type QuestRef } from '../../state/store'
import type { Saved, SavedCe, SavedMember } from '../questCalc/saved'

/** 味方の枠（0・1 = 前衛、2〜4 = 控え）。ランキングする騎が前衛の 1 枠に入る */
export const HELPER_LABEL = ['前衛2', '前衛3', '控え1', '控え2', '控え3']

/** 黒の聖杯（ランキングする騎の礼装の初期値） */
export const BLACK_GRAIL = 9400480
const defaultCe = (): SavedCe => ({ equipId: BLACK_GRAIL, mlb: true, limit: 4, level: 100 })

/** 味方の編成（共通か、宝具の色ごと） */
export interface RankParty {
  members: SavedMember[]
  /** サポート候補から入れた枠 */
  supports: number[]
  /** 味方ごと（uid）の使うスキル */
  sel: Record<string, SkillSel>
  mc: Saved['mc']
  mcSel: SkillSel
  /** ランキングする騎に持たせる礼装 */
  ce: SavedCe | null
}
export const emptyParty = (): RankParty => ({ members: [], supports: [], sel: {}, mc: null, mcSel: {}, ce: defaultCe() })

export const PARTY_COLORS = [['buster', 'Buster'], ['arts', 'Arts'], ['quick', 'Quick']] as const
export type PartyKey = 'all' | (typeof PARTY_COLORS)[number][0]

export interface RankTab {
  questRef?: QuestRef | null
  customWaves?: EnemySpec[][] | null
  /** 狙う敵。null = いちばん HP の高い敵 */
  target: { wave: number; index: number } | null
  /** common = どの騎も同じ編成、color = 宝具の色ごと */
  mode: 'common' | 'color'
  /** 色ごとのときに、いま編成している色 */
  edit: Exclude<PartyKey, 'all'>
  parties: Record<PartyKey, RankParty>
  /** ランキングする騎が使わないスキル枠（騎ごとの指定が無いとき） */
  selfOff: number[]
  /** 騎（svtId）ごとに変えた使い方 */
  self: Record<number, SkillSel>
  /** 宝具レベル（★5・★4・★3 以下・巡霊の祝祭の対象） */
  npLv: { np5: number; np4: number; npLow: number; npJunrei: number }
  /** 所持サーヴァントは、登録した宝具レベルを使う */
  ownedNp: boolean
  cards: ExtraCards
  rate?: number
  /** 並び順：狙った敵へのダメージ・全部の敵の合計 */
  sort: 'main' | 'total'
  filter: ServantFilter
}

export const newRankTab = (from?: RankTab): RankTab => ({
  questRef: from?.questRef,
  customWaves: from?.customWaves,
  target: from?.target ?? null,
  mode: 'common',
  edit: 'buster',
  parties: { all: emptyParty(), buster: emptyParty(), arts: emptyParty(), quick: emptyParty() },
  selfOff: [],
  self: {},
  npLv: { np5: DEFAULT_ADD.np5, np4: DEFAULT_ADD.np4, npLow: DEFAULT_ADD.npLow, npJunrei: DEFAULT_ADD.npJunrei },
  ownedNp: true,
  cards: 0,
  sort: 'main',
  filter: emptyServantFilter,
})

export const RANK_KEY = 'sheba:ranking:tabs:v2'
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
