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
  /** 概念礼装グループの ID（設定すると、その礼装リストの中から探索が選ぶ。ceId が 0 以外ならそちらが優先） */
  cePresetId?: string
  /** 使う宝具の ID（宝具タイプ変更・形態変化のあるサーヴァントだけ。未設定は既定） */
  npId?: number
  /** スキル番号（1〜3）ごとに使うスキルの ID（形態変化のあるサーヴァントだけ。未設定は既定） */
  skillIds?: Record<number, number>
  /** ランダムに発生する効果の選択（engine/parse.ts の RandomPicks。未設定は発動しない） */
  random?: Record<string, number>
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

/** 上書きできる項目（編成の騎ごとに、所持の値を一時的に変えて試す） */
export type ServantOverride = Partial<Pick<ServantEntry, 'level' | 'npLevel' | 'skills' | 'appends' | 'fou' | 'grand' | 'bond' | 'npId' | 'skillIds' | 'npSeconds' | 'ceId' | 'cePresetId'>>

/** 編成（旧称プリセット）の 1 騎。所持サーヴァントの中から（所持外も可）選ぶ。人数の制限は無い */
export interface PresetMember {
  svtId: number
  /** 所持の値の上書き（所持外の騎は、既定値への上書き） */
  override?: ServantOverride
}
export interface SvtPreset {
  id: string
  name: string
  members: PresetMember[]
  /** クエスト計算の枠（0〜2 = 前衛、3〜5 = 控え）に入れる騎の svtId。任意 */
  slots?: (number | null)[]
}

/** 概念礼装グループ：礼装のリスト（凸・レベル・枚数つき）。複数の騎で使い回せる */
export interface CePreset {
  id: string
  name: string
  items: CeEntry[]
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
  /** 全件探索 v2：宝具威力ランキングで使う上位の数（既定 30。0 = 全員） */
  v2NpTop?: number
  /** 全件探索 v2：カード威力ランキングで使う上位の数（通常カードを使う設定のとき。既定 30。0 = 全員） */
  v2CardTop?: number
  /** 解が無いとき、自動で追加探索（許容育成まで上げて探す）を行う */
  autoExtra?: boolean
  /** 追加探索で、乱数 1.0 の場合も探す */
  extraTryMaxRate?: boolean
  /** 並列に動かす Worker の数（0 = 自動） */
  workers: number
  maxResults: number
  criteria: Criterion[]
  /** 仮想礼装（ATK・開始時 NP だけで効果は自由）で解けるかを、所持礼装より先に調べる（既定 ON） */
  virtualCe?: boolean
  /** 同じ礼装を、所持している枚数より多く使ってよい（既定 OFF） */
  ceOverCount?: boolean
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

/** 新しく足すときの礼装の凸状態とレベル（max = その凸数の上限、min = Lv1） */
export interface CeDefault {
  mlb: boolean
  level: 'max' | 'min'
}
/** 新しく足すときの既定値（サーヴァント・礼装を選ぶポップアップで変える） */
export interface AddDefaults {
  /** 宝具レベル：★5・★4・巡霊の祝祭の対象・★3 以下の恒常とフレポ */
  np5: number
  np4: number
  npJunrei: number
  npLow: number
  /** 礼装：★4・★5（とイベント礼装）・それ以外の★3 以下 */
  ceHigh: CeDefault
  ceLow: CeDefault
}
export const DEFAULT_ADD: AddDefaults = {
  np5: 1,
  np4: 1,
  npJunrei: 5,
  npLow: 5,
  ceHigh: { mlb: false, level: 'max' },
  ceLow: { mlb: true, level: 'min' },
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
  addDefaults?: AddDefaults
  /** 手入力の敵編成（quest より優先） */
  customWaves: EnemySpec[][] | null
  settings: Settings
  /** 既定で登録したことのある ID（解除したものを再び足さないため。`src/seed.ts`） */
  seededMcs?: number[]
  /** 概念礼装グループ（所持礼装は大元。騎ごとに、おまかせ・なし・固定・グループから選ぶ） */
  cePresets?: CePreset[]
  /** 編成（所持サーヴァントは大元。探索に使う騎の選び方） */
  svtPresets?: SvtPreset[]
  /** 探索で使っている編成の ID（未設定 = 所持サーヴァント全部） */
  activeSvtPreset?: string | null
  /** お気に入り（サーヴァントは図鑑の ID、礼装は礼装の ID）。一覧の一番上に並べる */
  favorites?: { owned: number[]; supports: number[]; ces: number[] }
}

export const DEFAULT_SETTINGS: Settings = {
  allowPunch: false,
  allowCrit: false,
  allowStar: false,
  overkillOnKillingHit: true,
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

/** グランドの枠：クラスごとに 1 騎。エクストラクラスはⅠとⅡの 2 枠にまとまる（クラススコアの分け方と同じ）。
 * 自分の騎だけの制限で、サポート（フレンド）のグランドとは重なってよい */
export function grandGroup(className: string): string {
  if (['saber', 'archer', 'lancer', 'rider', 'caster', 'assassin', 'berserker'].includes(className)) return className
  return ['shielder', 'ruler', 'avenger', 'moonCancer'].includes(className) ? 'extra1' : 'extra2'
}

/** others の中で、servant と同じグランドの枠にすでに指定されている騎の名前 */
export function grandRival(others: ServantEntry[], servant: { className: string } | undefined, byId: Map<number, { name: string; className: string }> | undefined): string | undefined {
  if (!servant) return undefined
  const group = grandGroup(servant.className)
  for (const x of others) {
    const b = x.grand ? byId?.get(x.svtId) : undefined
    if (b && grandGroup(b.className) === group) return b.name
  }
  return undefined
}

const MAX_LEVEL = [65, 60, 65, 70, 80, 90]
/** 聖杯を使っていないときの最大レベル（レアリティ順の値はゲームデータの lvMax） */
export const defaultServantLevel = (rarity?: number) => MAX_LEVEL[rarity ?? -1] ?? 90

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

export function defaultState(): AppState {
  return {
    version: 1,
    owned: [],
    supports: [],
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

const KEY = 'sheba:state:v2'

export function loadState(): AppState {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return defaultState()
    const parsed = JSON.parse(raw) as AppState
    return { ...defaultState(), ...parsed, settings: { ...DEFAULT_SETTINGS, ...parsed.settings } }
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
  return { ...defaultState(), ...parsed, settings: { ...DEFAULT_SETTINGS, ...parsed.settings } }
}
