
/** ステップ実行のフェーズ（番号は 1 から。画面に「フェーズ k / STEP_PHASES.length」と出す） */

export const STEP_PHASES = [
  '編成の足切り',
  '通常探索（宝具担当ごとの手順探し）',
  '控えのある編成の候補づくり',
  '控えのある編成（4 騎）の探索',
  '控えのある編成（5〜6 騎）の探索',
  '惜しい編成の集計',
  '終了',
] as const
/** ステップ実行の 1 区切り：フェーズ番号とそのフェーズの中のステップ番号、何をしたか */

export interface StepInfo {
  phase: number
  phaseName: string
  /** フェーズの中のステップ番号（1 から） */
  step: number
  /** フェーズの中のステップ数の見込み（分かるときだけ） */
  stepTotal?: number
  title: string
  lines: string[]
  /** ここまでに見つかった解の数 */
  found: number
}
export interface StepEvent {
  stepInfo: StepInfo
}
