// デバッグ用プリセット：ステージとサーヴァントを固定して、探索（と探索木）を同じ条件で繰り返し確かめる。
// 所持データ・サポートは使わない。礼装は固定の数枚だけ。サーヴァントは、先頭から n 騎（3〜7）を使う。
import { DEFAULT_SETTINGS, newServantEntry } from './store'
import type { AppState, CeEntry, ServantEntry } from './store'

/** オーディール・コール「荒野の歓楽」（90++）。3 wave（槍 3 体 → 槍 3 体 → 槍 1 体 55 万）。敵はすべてランサー */
export const DEBUG_QUEST = { questId: 94093201, phase: 1 }
export const DEBUG_QUEST_LABEL = 'オーディール・コール 荒野の歓楽（90++）'

/** 固定のサーヴァント（探索に使う順）。育成は聖杯を使わない最大・スキル 10/10/10・フォウ 1000 を基本に、一部だけ上げる */
const SERVANTS: { svtId: number; name: string; npLevel?: number; tweak?: Partial<ServantEntry> }[] = [
  { svtId: 201500, name: 'アルジュナ', npLevel: 5 },
  { svtId: 500800, name: 'マーリン' },
  { svtId: 501900, name: '諸葛孔明〔エルメロイⅡ世〕' },
  { svtId: 503900, name: 'スカサハ＝スカディ' },
  { svtId: 504500, name: 'アルトリア・キャスター' },
  { svtId: 500300, name: '玉藻の前' },
  { svtId: 200200, name: 'ギルガメッシュ', npLevel: 5 },
]

/** 固定の礼装（限凸・最大レベル）：カレイドスコープ（開始時 NP）・黒の聖杯（宝具威力） */
const CES: { equipId: number; count: number }[] = [
  { equipId: 9400340, count: 2 },
  { equipId: 9400480, count: 2 },
]

export const DEBUG_SIZES = [3, 4, 5, 6, 7] as const
export const debugServantNames = (n: number) => SERVANTS.slice(0, n).map((s) => s.name)

/** プリセットの状態。ユーザーの設定は、並列数と制限時間だけ引き継ぐ */
export function debugPresetState(state: AppState, n: number): AppState {
  const owned = SERVANTS.slice(0, n).map((s) => ({
    ...newServantEntry(s.svtId, false, s.npLevel ?? 1, 5),
    uid: `debug-${s.svtId}`,
    ...s.tweak,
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
