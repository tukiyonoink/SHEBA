// デバッグ用プリセット：ステージとサーヴァントを固定して、探索（と探索木）を同じ条件で繰り返し確かめる。
// 所持データ・サポートは使わない。礼装・マスター礼装は使わない（絆アップ礼装を積むために、礼装なしの解を見る）。サーヴァントは、先頭から n 騎を使う（今は 3 騎のみ）。
import { DEFAULT_SETTINGS, newServantEntry } from './store'
import type { AppState, ServantEntry } from './store'

/** オーディール・コール「常夏即売会場」（ハワイ。94095301） */
export const DEBUG_QUEST = { questId: 94095301, phase: 1 }
export const DEBUG_QUEST_LABEL = 'オーディール・コール 常夏即売会場'

/**
 * 固定のサーヴァント（探索に使う順）。スキル 10/10/10・アペンド 2 を Lv10。
 * Lv・フォウ・宝具レベルは、ユーザーが攻略手順の再現に使ったもの（ATK：カーマ 12619+1050、リリス 11971+2000、ロウヒ 16493+2000）。
 */
const SERVANTS: { svtId: number; name: string; npLevel: number; level: number; fou: number }[] = [
  { svtId: 603700, name: 'カーマ', npLevel: 3, level: 100, fou: 1050 },
  { svtId: 405900, name: 'リリス〔水着〕', npLevel: 2, level: 90, fou: 2000 },
  { svtId: 705000, name: 'ロウヒ', npLevel: 5, level: 120, fou: 2000 },
]

export const DEBUG_SIZES = [3] as const
export const debugServantNames = (n: number) => SERVANTS.slice(0, n).map((s) => s.name)

/** プリセットの状態。ユーザーの設定は、並列数と制限時間だけ引き継ぐ */
export function debugPresetState(state: AppState, n: number): AppState {
  const owned = SERVANTS.slice(0, n).map((s) => ({
    ...newServantEntry(s.svtId, false, s.npLevel, 5),
    uid: `debug-${s.svtId}`,
    level: s.level,
    fou: s.fou,
    skills: [10, 10, 10] as ServantEntry['skills'],
    appends: [0, 10, 0, 0, 0] as ServantEntry['appends'],
  }))
  return {
    ...state,
    owned,
    supports: [],
    // 礼装・マスター礼装なし
    ces: [],
    mcs: [],
    classBoards: [],
    quest: DEBUG_QUEST,
    customWaves: null,
    settings: { ...DEFAULT_SETTINGS, workers: state.settings.workers, timeLimitSec: state.settings.timeLimitSec, exhaustiveLimitMin: state.settings.exhaustiveLimitMin, maxCost: 0 },
  }
}
