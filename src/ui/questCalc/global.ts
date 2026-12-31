// クエスト計算の全タブ共通設定（どのタブにも効く）。
import type { AutoCrit } from '../../calc/questCalc'

export interface GlobalSettings {
  /** 味方のバフをカードの下に出す（デバフは常に出す） */
  showBuffs: boolean
  /** 説明のチップ：すぐ・少し遅れて・出さない */
  tip: 'now' | 'slow' | 'off'
  /** 手順の通常カードに自動でクリティカルのチェックを入れる条件 */
  autoCrit: AutoCrit
  /** カードの説明チップにヒット数を出す */
  hitTip: boolean
  /** タブを削除する前に確かめる */
  confirmTabDelete: boolean
  /** 編成はいつも一括編成（個別編成との切り替えを出さない） */
  alwaysBulk: boolean
  /** 乱数の既定（タブで選んでいなければこれ） */
  rate: number
  /** スター発生率の既定 */
  starMode: StarMode
}

export const RATES = [[0.9, '最低 0.9'], [1, '平均 1.0'], [1.1, '最大 1.1']] as const
export const STAR_MODES = [['sure', '確定'], ['expected', '期待値'], ['max', '最大']] as const
export type StarMode = (typeof STAR_MODES)[number][0]

export const GLOBAL_KEY = 'sheba:qcalc:global:v1'
const DEFAULT: GlobalSettings = { showBuffs: true, tip: 'now', autoCrit: 'star', hitTip: true, confirmTabDelete: false, alwaysBulk: false, rate: 0.9, starMode: 'expected' }

export function loadGlobal(): GlobalSettings {
  try {
    return { ...DEFAULT, ...(JSON.parse(localStorage.getItem(GLOBAL_KEY) ?? 'null') as Partial<GlobalSettings> | null) }
  } catch {
    return DEFAULT
  }
}
