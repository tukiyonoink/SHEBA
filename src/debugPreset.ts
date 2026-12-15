// デバッグ用プリセット：ステージとサーヴァントを固定して、探索（と探索木）を同じ条件で繰り返し確かめる。
// 所持データ・サポートは使わない。礼装は固定の数枚だけ。サーヴァントは、先頭から n 騎を使う（今は 3 騎のみ）。
import { DEFAULT_SETTINGS, newServantEntry } from './store'
import type { AppState, CeEntry, ServantEntry } from './store'

/** オーディール・コール「常夏即売会場」（ハワイ。94095301） */
export const DEBUG_QUEST = { questId: 94095301, phase: 1 }
export const DEBUG_QUEST_LABEL = 'オーディール・コール 常夏即売会場'

/** 固定のサーヴァント（探索に使う順）。全員 Lv90・スキル 10/10/10・アペンド 2 を Lv10、フォウ 1000 */
const SERVANTS: { svtId: number; name: string; npLevel: number }[] = [
  { svtId: 603700, name: 'カーマ', npLevel: 3 },
  { svtId: 405900, name: 'リリス〔水着〕', npLevel: 2 },
  { svtId: 705000, name: 'ロウヒ', npLevel: 3 },
]

/** 固定の礼装（限凸・最大レベル）：カレイドスコープ（開始時 NP）・黒の聖杯（宝具威力） */
const CES: { equipId: number; count: number }[] = [
  { equipId: 9400340, count: 2 },
  { equipId: 9400480, count: 2 },
]

export const DEBUG_SIZES = [3] as const
export const debugServantNames = (n: number) => SERVANTS.slice(0, n).map((s) => s.name)

/** プリセットの状態。ユーザーの設定は、並列数と制限時間だけ引き継ぐ */
export function debugPresetState(state: AppState, n: number): AppState {
  const owned = SERVANTS.slice(0, n).map((s) => ({
    ...newServantEntry(s.svtId, false, s.npLevel, 5),
    uid: `debug-${s.svtId}`,
    level: 90,
    skills: [10, 10, 10] as ServantEntry['skills'],
    appends: [0, 10, 0, 0, 0] as ServantEntry['appends'],
  }))
  return {
    ...state,
    owned,
    supports: [],
    ces: CES.map((c): CeEntry => ({ uid: `debug-ce-${c.equipId}`, equipId: c.equipId, mlb: true, limit: 4, count: c.count })),
    // マスター礼装：決戦用・カルデア戦闘服（オーダーチェンジ）・ノーマル
    mcs: [
      { mcId: 210, level: 10 },
      { mcId: 20, level: 10 },
      { mcId: 440, level: 10 },
    ],
    classBoards: [],
    quest: DEBUG_QUEST,
    customWaves: null,
    settings: { ...DEFAULT_SETTINGS, workers: state.settings.workers, timeLimitSec: state.settings.timeLimitSec, maxCost: 0 },
  }
}
