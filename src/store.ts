// 入力データ（所持状況・設定）をブラウザの localStorage に保存する。
import { useCallback, useEffect, useState } from 'react'
import type { Criterion } from './engine/search'
import type { EnemySpec } from './engine/types'

/** マスター好感度ゲージを持つサーヴァント（スペース・エレシュキガル）。絆レベルの入力欄を出す */
export const SPACE_ERESH_ID = 3300200

export interface ServantEntry {
  uid: string
  svtId: number
  level: number
  npLevel: number
  skills: [number, number, number]
  /** アペンドスキル 1〜5 のレベル（0 = 未開放） */
  appends: [number, number, number, number, number]
  fou: number
  /** グランドサーヴァントに指定している（ATK +1000。同時に 1 騎だけ）。未設定は false */
  grand?: boolean
  /** 絆レベル（スペース・エレシュキガルのマスター好感度だけに使う。未設定は 0） */
  bond?: number
  /** サポートの概念礼装（図鑑の礼装 ID。0 = なし、未設定 = 探索が選ぶ。完凸 Lv 最大として扱う） */
  ceId?: number
  /** 使う宝具の ID（宝具タイプ変更・形態変化のあるサーヴァントだけ。未設定は既定） */
  npId?: number
  /** スキル番号（1〜3）ごとに使うスキルの ID（形態変化のあるサーヴァントだけ。未設定は既定） */
  skillIds?: Record<number, number>
  /** 宝具演出の秒数（未設定なら既定値） */
  npSeconds?: number
  /** 探索に使うか */
  /** 以前の「使う」チェックの名残り（今は見ない。常に true） */
  enabled: boolean
}

/** 所持礼装。1 枚ずつ（凸・レベルごと）に管理し、凸・レベルが同じものだけ枚数でまとめる */
export interface CeEntry {
  uid: string
  equipId: number
  /** 限凸か（limit === 4 と同じ。探索などはこちらを見る） */
  mlb: boolean
  /** 凸数 0〜4 */
  limit: number
  count: number
  /** レベル（未設定なら限凸は最大レベル、未凸は Lv1。古い登録だけ） */
  level?: number
}

export interface McEntry {
  mcId: number
  level: number
}

export interface Settings {
  allowPunch: boolean
  allowCrit: boolean
  /** スターを計算する（クリティカルはスター 50 個以上のターンだけ）。既定 OFF */
  allowStar?: boolean
  overkillOnKillingHit: boolean
  /** オーバーキル判定の既定を「とどめの hit も数える」に変えたことの印（一度だけ保存済みの設定を直す） */
  overkillRule?: number
  /** ブレイブチェイン（通常カード 2 枚＋宝具＋Extra Attack）を使う。必要なカードが配られる前提 */
  allowBrave: boolean
  /** 宝具を撃たない wave を、通常カード 3 枚＋Extra Attack で倒すことを許す。必要なカードが配られる前提 */
  allowCardWave?: boolean
  /** 敵への即死（確殺のときだけ）を使う */
  allowInstantDeath?: boolean
  /** 乱数（0.9〜1.1。既定は最低の 0.9） */
  randomRate: number
  maxNpPerWave: number
  /** 最後の Wave を倒すのにかけてよい最大ターン数（1 = 1 ターンで倒す。長期戦の周回用） */
  finalWaveTurns: number
  defaultNpSeconds: number
  skillSeconds: number
  punchSeconds: number
  timeLimitSec: number
  /** 全件探索の制限時間（分。既定 10） */
  exhaustiveLimitMin: number
  /** 解が無いとき、自動で追加探索（許容育成まで上げて探す）を行う */
  autoExtra?: boolean
  /** 追加探索で、乱数 1.0 の場合も探す */
  extraTryMaxRate?: boolean
  /** 並列に動かす Worker の数（0 = 自動） */
  workers: number
  maxResults: number
  criteria: Criterion[]
  /** サポートの礼装は所持礼装（限凸扱い）から選ぶ */
  supportCeFromOwned: boolean
  /** 礼装スキルのオーダーチェンジを使う編成も探す */
  allowOrderChange: boolean
  /** 編成コストの上限（0 = 制限なし）。サポートとその礼装は数えない */
  maxCost: number
}

export interface QuestRef {
  questId: number
  phase: number
}

export interface AppState {
  version: 1
  owned: ServantEntry[]
  supports: ServantEntry[]
  ces: CeEntry[]
  mcs: McEntry[]
  classBoards: number[]
  /** 未解放のクラススコアのマス ID（チェック済みの盤面の中で。無ければ全マス解放） */
  classLocked?: number[]
  quest: QuestRef | null
  /** 手入力の敵編成（quest より優先） */
  customWaves: EnemySpec[][] | null
  settings: Settings
  /** 既定で登録したことのある ID（解除したものを再び足さないため。`src/seed.ts`） */
  seededSvts?: number[]
  seededMcs?: number[]
  /** お気に入り（サーヴァントは図鑑の ID、礼装は礼装の ID）。一覧の一番上に並べる */
  favorites?: { owned: number[]; supports: number[]; ces: number[] }
  /** 以前の既定のサポート候補（未編集のもの）を一度だけ外した */
  supportsCleared?: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  allowPunch: false,
  allowCrit: false,
  allowStar: false,
  overkillOnKillingHit: true,
  overkillRule: 2,
  allowBrave: false,
  allowCardWave: false,
  allowInstantDeath: false,
  randomRate: 0.9,
  maxNpPerWave: 1,
  finalWaveTurns: 1,
  defaultNpSeconds: 15,
  skillSeconds: 2,
  punchSeconds: 2,
  timeLimitSec: 30,
  exhaustiveLimitMin: 10,
  autoExtra: false,
  extraTryMaxRate: false,
  workers: 0,
  maxResults: 100,
  criteria: ['turns', 'orderChange', 'time', 'skills', 'freeCe', 'npCount'],
  supportCeFromOwned: true,
  allowOrderChange: true,
  maxCost: 118,
}

/** グランドサーヴァントに指定したときの ATK の上乗せ */
export const GRAND_ATK = 1000

/** 以前の既定のサポート候補（よく使われる配布・恒常の支援サーヴァント）。今は何も登録しない */
const DEFAULT_SUPPORT_IDS = [504500, 503900, 604200, 2800100, 501900, 500800, 901400]

/** 聖杯を使わない最大レベル（★5=90, ★4=80, ★3=70, ★2=60, ★1=50） */
export const defaultServantLevel = (rarity?: number) => (rarity && rarity >= 1 && rarity <= 5 ? 50 + (rarity - 1) * 10 : 90)

export function newServantEntry(svtId: number, support: boolean, npLevel = 1, rarity?: number): ServantEntry {
  return {
    uid: `${support ? 'sup' : 'own'}-${svtId}-${Math.random().toString(36).slice(2, 8)}`,
    svtId,
    level: support ? 90 : defaultServantLevel(rarity),
    npLevel,
    skills: [10, 10, 10],
    appends: [0, 0, 0, 0, 0],
    fou: support ? 1000 : 1000,
    enabled: true,
  }
}

const isUntouchedSupport = (e: ServantEntry) =>
  e.level === 90 && e.npLevel === 1 && e.fou === 1000 && e.skills.every((v) => v === 10) && e.appends.every((v) => v === 0) && !e.grand && e.ceId === undefined && e.npSeconds === undefined

export type FavKind = 'owned' | 'supports' | 'ces'
export const favoritesOf = (s: AppState, kind: FavKind): number[] => s.favorites?.[kind] ?? []
/** お気に入りを付ける・外す */
export function toggleFavorite(s: AppState, kind: FavKind, id: number): AppState {
  const cur = favoritesOf(s, kind)
  const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]
  return { ...s, favorites: { owned: [], supports: [], ces: [], ...s.favorites, [kind]: next } }
}

export function newCeUid(equipId: number): string {
  return `ce-${equipId}-${Math.random().toString(36).slice(2, 8)}`
}

/** 古い保存データ（礼装ごとに 1 件、uid・凸数なし）を読めるようにする */
function migrate(s: AppState): AppState {
  return {
    ...s,
    // 後から増えた評価項目は先頭に足す
    settings: { ...s.settings, ...(s.settings.overkillRule === 2 ? {} : { overkillOnKillingHit: true, overkillRule: 2 }), criteria: [...DEFAULT_SETTINGS.criteria.filter((c) => !s.settings.criteria.includes(c)), ...s.settings.criteria] },
    ces: s.ces.map((c) => ({ ...c, uid: c.uid ?? newCeUid(c.equipId), limit: c.limit ?? (c.mlb ? 4 : 0) })),
    // 以前は既定でサポート候補が登録されていた。手を入れていないものは一度だけ外す（サポートは選んでから登録する）
    ...(s.supportsCleared
      ? {}
      : {
          supports: s.supports.filter((e) => !(DEFAULT_SUPPORT_IDS.includes(e.svtId) && isUntouchedSupport(e))),
          supportsCleared: true,
        }),
  }
}

export function defaultState(): AppState {
  return {
    version: 1,
    owned: [],
    supports: [],
    supportsCleared: true,
    ces: [],
    // マスター礼装は全部をレベル 1 で登録する（データの読み込み後に src/seed.ts が足す）
    mcs: [],
    classBoards: [],
    quest: null,
    customWaves: null,
    settings: DEFAULT_SETTINGS,
  }
}

// マスターレベルとコスト上限の対応（ゲームデータ NiceUserLevel の maxCost が変わるレベル）
const COST_STEPS: [number, number][] = [
  [1, 56], [3, 57], [5, 58], [7, 59], [9, 60], [11, 61], [13, 62], [15, 63], [17, 64], [19, 65],
  [21, 66], [23, 67], [25, 68], [27, 69], [29, 70], [31, 71], [33, 72], [35, 73], [37, 74], [39, 75],
  [41, 76], [43, 77], [45, 78], [47, 79], [49, 80], [51, 81], [53, 82], [55, 83], [57, 84], [59, 85],
  [61, 86], [63, 87], [65, 88], [67, 89], [69, 90], [71, 91], [73, 92], [75, 93], [77, 94], [79, 95],
  [81, 96], [83, 97], [85, 98], [87, 99], [89, 100], [92, 101], [95, 102], [98, 103], [101, 104], [104, 105],
  [107, 106], [111, 107], [115, 108], [119, 109], [123, 110], [127, 111], [140, 112], [150, 113], [160, 114], [170, 115],
  [180, 116], [190, 117], [200, 118],
]

/** マスターレベルでのコスト上限 */
export function costForMasterLevel(level: number): number {
  let cost = COST_STEPS[0][1]
  for (const [lv, c] of COST_STEPS) if (level >= lv) cost = c
  return cost
}

const KEY = 'sheba:state:v1'

export function loadState(): AppState {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return defaultState()
    const parsed = JSON.parse(raw) as AppState
    return migrate({ ...defaultState(), ...parsed, settings: { ...DEFAULT_SETTINGS, ...parsed.settings } })
  } catch {
    return defaultState()
  }
}

export function useAppState() {
  const [state, setState] = useState<AppState>(loadState)
  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(state))
  }, [state])
  const update = useCallback((fn: (s: AppState) => AppState) => setState((s) => fn(s)), [])
  return [state, update, setState] as const
}

export function exportState(state: AppState): string {
  return JSON.stringify(state, null, 2)
}

export function importState(json: string): AppState {
  const parsed = JSON.parse(json) as AppState
  if (parsed.version !== 1) throw new Error('対応していない形式です')
  return migrate({ ...defaultState(), ...parsed, settings: { ...DEFAULT_SETTINGS, ...parsed.settings } })
}
