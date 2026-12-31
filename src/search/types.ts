import type { SimResult, Plan } from '../engine/battleTypes'
import type { CeSpec, McSpec, QuestSpec, Relations, SimOptions, UnitSpec } from '../engine/types'
import type { TraceBatch } from './trace'

export type Criterion = 'orderChange' | 'time' | 'skills' | 'freeCe' | 'npCount' | 'turns'
export const CRITERION_LABEL: Record<Criterion, string> = {
  orderChange: 'オダチェン・自爆の少なさ',
  time: '演出時間の短さ',
  skills: 'スキル使用の少なさ',
  freeCe: '礼装の自由枠の多さ',
  npCount: '宝具回数の少なさ',
  turns: 'ターン数の少なさ',
}
export interface SearchSettings extends SimOptions {
  maxNpPerWave: number
  skillSeconds: number
  punchSeconds: number
  timeLimitMs: number
  /** 全件探索の制限時間（ミリ秒。既定 10 分） */
  exhaustiveLimitMs?: number
  maxResults: number
  criteria: Criterion[]
  /** 礼装スキルのオーダーチェンジを使う編成も探す */
  allowOrderChange: boolean
  /** 編成コストの上限（0 = 制限なし）。サポートとその礼装は数えない */
  maxCost?: number
  /**
   * 全件探索：時間と結果数の上限をなくし、足切りの手前で打ち切る絞り込み（候補の数の制限）をやめて、条件に合う編成を取りこぼさないようにする。
   * 全員を許容育成まで強化した状態でも探し、必要な強化だけに絞って提案する。
   */
  exhaustive?: boolean
  /**
   * フェイズ 1-2：宝具火力 DB を使う。探索の開始時に騎ごとの「出せる最大の宝具火力」（wave ごと。特攻が敵に効くかも持つ）を 1 回計算し、
   * 編成を調べる前に「どの wave も撃てる騎がいない編成」を落とす（足切り理由 `db`）。OFF（1-1）は従来どおり。解は同じになるはず
   */
  npDb?: boolean
  /** 探索木を記録する（デバッグ用。`SearchInput.onTrace` に送る） */
  trace?: boolean
  /**
   * ステップ実行（デバッグ用）：探索の区切りごとに `StepEvent` を出す。呼び出し側（Worker）が次を引くまで探索は進まない。
   * 区切りを待つ間に時間が経つので、制限時間は無効にする
   */
  stepMode?: boolean
  /** 解が見つからなかったとき、自動で追加探索（許容育成まで上げて探す）を行う。既定 OFF（ボタンで行える） */
  autoExtra?: boolean
  /** 追加探索で、乱数 1.0（最高乱数ではなく平均）の場合も探す。既定 OFF */
  extraTryMaxRate?: boolean
  /** 追加探索だけを行う（本探索はしない。「追加探索」ボタン用） */
  extraOnly?: boolean
  /** 同じ礼装を、所持している枚数より多く使ってよい */
  ceOverCount?: boolean
  /** 仮想礼装（ATK・開始時 NP だけで効果は自由）で解けるかを、所持礼装より先に調べる。省略 = 使う */
  virtualCe?: boolean
  /** 全件探索 v2（Notion の仕様書 search-logic-v2 に沿った別実装）を使う。`exhaustive` も一緒に立てる */
  exhaustiveV2?: boolean
  /** v2：宝具威力ランキングで使う上位の騎の数（既定 30。0 = 全員） */
  v2NpTop?: number
  /** v2：カード威力ランキングで使う上位の騎の数（通常カードを使う設定のときだけ。既定 30。0 = 全員） */
  v2CardTop?: number
  /** v2：編成の人数の上限（3〜6。既定 6） */
  v2MaxSize?: number
}
export interface CePoolEntry {
  spec: CeSpec
  count: number
}
export interface SearchInput {
  quest: QuestSpec
  rel: Relations
  owned: UnitSpec[]
  supports: UnitSpec[]
  ces: CePoolEntry[]
  supportCes: CeSpec[]
  mcs: McSpec[]
  settings: SearchSettings
  /** 並列探索：全体を count 個に分けた index 番目だけを調べる（省略すると全部） */
  shard?: { index: number; count: number} 
  /** 探索木の記録の送り先（`settings.trace` が ON のとき。Worker の中で付ける） */
  onTrace?: (batch: TraceBatch) => void
  /** 「少しの強化」の提案に使う、所持サーヴァントの強化版（UnitSpec.key ごと。変更数の少ない順） */
  upgrades?: Record<string, UnitUpgrade[]>
  /** 追加探索：すでに見つかっている最良の解（これより良い編成を探す） */
  knownBest?: Metrics
  /** 再開：前回までに調べ終えた単位（`SearchCheckpoint.key`）。全件探索だけ。調べ終えた編成は飛ばす */
  resume?: { done: string[]} 
}
/** 調べ終えた編成の印（再開用。IndexedDB に保存する） */

export interface SearchCheckpoint {
  checkpoint: string
}
export interface UnitUpgrade {
  label: string
  unit: UnitSpec
}
/** 編成が見つからない・もっと良い編成がある場合の、少しの強化（または乱数の変更）の提案 */

export interface Suggestion {
  /** 'found' = 強化すると編成が見つかる、'better' = 見つかった編成より良くなる */
  kind: 'found' | 'better'
  changes: string[]
  solution: Solution
  signature: string
}
/** 解が見つからなかったときの惜しい編成（全スキルを使った最良の形でも届かなかったもの） */

export interface NearMiss {
  near: {
    plan: Plan
    sim: SimResult
    metrics: Metrics
    /** 進み具合（0〜1。1 に近いほど惜しい） */
    progress: number
    failTurn?: number
    failKind?: SimResult['failKind']
    signature: string
  }
}
export interface Metrics {
  orderChange: number
  skills: number
  mcSkills: number
  npCount: number
  punches: number
  ceUsed: number
  freeCe: number
  supportCe: boolean
  seconds: number
  turns: number
}
export interface Solution {
  plan: Plan
  sim: SimResult
  metrics: Metrics
  signature: string
  /** 礼装・マスター礼装の代わりに使えるもの（「礼装なしでも可」「下位互換の△△でも可」）。余裕が大きいときの提案 */
  ceAlt?: string[]
  /** 仮想礼装を使った騎（その礼装に求める最小の ATK・開始時 NP と、条件を満たす所持礼装） */
  virtualCe?: { unit: number; label: string; matches: string[]} []
}
export interface SearchProgress {
  /** 'orderChange' = オーダーチェンジ編成の探索中 */
  phase?: 'party' | 'orderChange' | 'suggest'
  checkedParties: number
  totalParties: number
  candidates: number
  found: number
  elapsedMs: number
  done: boolean
  /** 全件探索が制限時間に達して打ち切られた（未完了） */
  timedOut?: boolean
  /** 足切りで落とした編成の数（理由別）。全件探索で、解が無いことの確認に使う */
  cuts?: { cost: number; damage: number; supply: number; db?: number; attacker?: number; assign?: number} 
}
