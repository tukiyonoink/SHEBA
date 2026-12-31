// クエスト計算の全体設定（どのタブにも効く）。
import type { AutoCrit } from '../../calc/questCalc'

export interface GlobalSettings {
  /** 味方のバフをカードの下に出す（デバフは常に出す） */
  showBuffs: boolean
  /** 説明のチップ：すぐ・少し遅れて・出さない */
  tip: 'now' | 'slow' | 'off'
  /** 後のターンで使うスキルを、前のターンに「〇W 使用」と出す */
  reserve: boolean
  /** 手順の通常カードに自動でクリティカルのチェックを入れる条件 */
  autoCrit: AutoCrit
  /** カードの説明チップにヒット数を出す */
  hitTip: boolean
  /** 手順の全体宝具に、敵全体の合計ダメージも出す */
  showAoeTotal: boolean
  /** タブを削除する前に確かめる */
  confirmTabDelete: boolean
}

export const GLOBAL_KEY = 'sheba:qcalc:global:v1'
const DEFAULT: GlobalSettings = { showBuffs: true, tip: 'now', reserve: true, autoCrit: 'star', hitTip: true, showAoeTotal: true, confirmTabDelete: false }

export function loadGlobal(): GlobalSettings {
  try {
    return { ...DEFAULT, ...(JSON.parse(localStorage.getItem(GLOBAL_KEY) ?? 'null') as Partial<GlobalSettings> | null) }
  } catch {
    return DEFAULT
  }
}
