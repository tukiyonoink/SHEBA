// 入力データ（所持状況・設定）をブラウザの localStorage に保存する。
import { useCallback, useEffect, useState } from 'react'
import type { Criterion } from './engine/search'
import type { EnemySpec } from './engine/types'

export interface ServantEntry {
  uid: string
  svtId: number
  level: number
  npLevel: number
  skills: [number, number, number]
  /** アペンドスキル 1〜5 のレベル（0 = 未開放） */
  appends: [number, number, number, number, number]
  fou: number
  /** 宝具演出の秒数（未設定なら既定値） */
  npSeconds?: number
  /** 探索に使うか */
  enabled: boolean
}

export interface CeEntry {
  equipId: number
  mlb: boolean
  count: number
}

export interface McEntry {
  mcId: number
  level: number
}

export interface Settings {
  allowPunch: boolean
  allowCrit: boolean
  overkillOnKillingHit: boolean
  maxNpPerWave: number
  defaultNpSeconds: number
  skillSeconds: number
  punchSeconds: number
  timeLimitSec: number
  maxResults: number
  criteria: Criterion[]
  /** サポートの礼装は所持礼装（限凸扱い）から選ぶ */
  supportCeFromOwned: boolean
  /** 礼装スキルのオーダーチェンジを使う編成も探す */
  allowOrderChange: boolean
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
  quest: QuestRef | null
  /** 手入力の敵編成（quest より優先） */
  customWaves: EnemySpec[][] | null
  settings: Settings
}

export const DEFAULT_SETTINGS: Settings = {
  allowPunch: false,
  allowCrit: false,
  overkillOnKillingHit: false,
  maxNpPerWave: 1,
  defaultNpSeconds: 15,
  skillSeconds: 2,
  punchSeconds: 2,
  timeLimitSec: 30,
  maxResults: 100,
  criteria: ['orderChange', 'time', 'skills', 'freeCe', 'npCount'],
  supportCeFromOwned: true,
  allowOrderChange: true,
}

/** 既定のサポート候補（よく使われる配布・恒常の支援サーヴァント） */
const DEFAULT_SUPPORT_IDS = [504500, 503900, 604200, 2800100, 501900, 500800, 901400]

export function newServantEntry(svtId: number, support: boolean): ServantEntry {
  return {
    uid: `${support ? 'sup' : 'own'}-${svtId}-${Math.random().toString(36).slice(2, 8)}`,
    svtId,
    level: 90,
    npLevel: 1,
    skills: [10, 10, 10],
    appends: [0, 0, 0, 0, 0],
    fou: support ? 1000 : 1000,
    enabled: true,
  }
}

export function defaultState(): AppState {
  return {
    version: 1,
    owned: [],
    supports: DEFAULT_SUPPORT_IDS.map((id) => newServantEntry(id, true)),
    ces: [],
    mcs: [
      { mcId: 20, level: 10 },
      { mcId: 210, level: 10 },
    ],
    classBoards: [],
    quest: null,
    customWaves: null,
    settings: DEFAULT_SETTINGS,
  }
}

const KEY = 'sheba:state:v1'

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
