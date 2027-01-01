// 宝具威力ランキングのタブごとの条件（クエスト・味方・使うスキル・絞り込み）。
import type { SkillSel } from '../../calc/npRanking'
import type { EnemySpec } from '../../engine/types'
import { emptyServantFilter, type ServantFilter } from '../../data/effectSearch'
import { SCARECROW } from '../../engine/scarecrow'
import { DEFAULT_ADD, newServantEntry, type QuestRef } from '../../state/store'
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
export type PartyColor = (typeof PARTY_COLORS)[number][0]
/** 編成の名前：共通か色。`hit:` が付くのは、分けたときのクリ殴り用 */
export type PartyKey = `${'' | 'hit:'}${'all' | PartyColor}`

/** 色ごとの編成の初期値（svtId・レア度） */
const DEFAULT_HELPERS: Record<PartyColor, [number, number][]> = {
  // マーリン・光のコヤンスカヤ・オベロン
  buster: [[500800, 5], [604200, 5], [2800100, 5]],
  // アルトリア・キャスター・玉藻の前・オベロン
  arts: [[504500, 5], [500300, 5], [2800100, 5]],
  // スカサハ＝スカディ（ルーラー・キャスター）・オベロン
  quick: [[901400, 5], [503900, 5], [2800100, 5]],
}
const defaultParty = (color: PartyColor): RankParty => ({
  ...emptyParty(),
  members: DEFAULT_HELPERS[color].map(([id, rarity], slot) => ({
    slot,
    entry: { ...newServantEntry(id, false, DEFAULT_ADD.np5, rarity), uid: `d-${color}-${id}` },
    ce: null,
  })),
})

/** 編成を写す（uid は写し先ごとに変える） */
export function copyParty(p: RankParty, prefix: string): RankParty {
  const uid = (old: string) => `${prefix}${old}`
  return {
    ...structuredClone(p),
    members: p.members.map((m) => ({ ...structuredClone(m), entry: { ...structuredClone(m.entry), uid: uid(m.entry.uid) } })),
    sel: Object.fromEntries(Object.entries(p.sel).map(([k, v]) => [uid(k), structuredClone(v)])),
  }
}

/** 宝具の切り方：撃つか、ほかに切るカードの枚数 */
export const NP_CARDS = [['none', 'なし'], ['0', '宝具のみ'], ['1', '＋最大火力1枚'], ['2', '＋最大火力2枚＋EX']] as const
export type NpCards = (typeof NP_CARDS)[number][0]
/** 殴りの枚数 */
export const HIT_CARDS = [[0, 'なし'], [1, '1枚'], [2, '2枚'], [3, '3枚＋EX']] as const
export type HitCards = (typeof HIT_CARDS)[number][0]

export const DEFAULT_OC = 5

export interface RankTab {
  questRef?: QuestRef | null
  customWaves?: EnemySpec[][] | null
  /** 狙う敵。null = いちばん HP の高い敵 */
  target: { wave: number; index: number } | null
  /** common = どの騎も同じ編成、color = 宝具の色ごと */
  mode: 'common' | 'color'
  /** 宝具とクリ殴りで編成を分ける */
  split: boolean
  parties: Partial<Record<PartyKey, RankParty>>
  /** ランキングする騎が使わないスキル枠（騎ごとの指定が無いとき） */
  selfOff: number[]
  /** 騎（svtId）ごとに変えた使い方 */
  self: Record<number, SkillSel>
  /** 宝具レベル（★5・★4・★3 以下・巡霊の祝祭の対象） */
  npLv: { np5: number; np4: number; npLow: number; npJunrei: number }
  /** 所持サーヴァントは、登録した宝具レベルを使う */
  ownedNp: boolean
  /** 宝具と殴りは、ダメージの高いほうを載せる */
  npCards: NpCards
  hitCards: HitCards
  /** 殴りを確定クリティカルにする */
  crit: boolean
  rate?: number
  /** 宝具の OC の段階（省略 = 5） */
  oc?: number
  /** 並び順：狙った敵へのダメージ・全部の敵の合計 */
  sort: 'main' | 'total'
  filter: ServantFilter
}

export const newRankTab = (from?: RankTab): RankTab => ({
  questRef: from ? from.questRef : { questId: SCARECROW.all, phase: 1 },
  customWaves: from?.customWaves,
  target: from?.target ?? null,
  mode: 'color',
  split: false,
  parties: { all: emptyParty(), buster: defaultParty('buster'), arts: defaultParty('arts'), quick: defaultParty('quick') },
  selfOff: [],
  self: {},
  npLv: { np5: DEFAULT_ADD.np5, np4: DEFAULT_ADD.np4, npLow: DEFAULT_ADD.npLow, npJunrei: DEFAULT_ADD.npJunrei },
  ownedNp: true,
  npCards: '0',
  hitCards: 0,
  crit: true,
  sort: 'main',
  filter: emptyServantFilter,
})

export const RANK_KEY = 'sheba:ranking:tabs:v3'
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
