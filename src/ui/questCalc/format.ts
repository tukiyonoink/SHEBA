// クエスト計算の表示用の小さな整形。
import type { UnitSpec } from '../../engine/types'

/** NP ゲージ（10000 = 100%）を % の文字にする */
export const pct = (g: number) => `${Math.floor(g / 100)}%`
/** スターの数（期待値は小数 1 桁まで） */
export const starText = (n: number) => String(Math.floor(n * 10 + 1e-6) / 10)
/** 宝具の範囲（手順に出す） */
export function npKind(u: UnitSpec | undefined): string {
  if (!u?.np.damaging) return '補助'
  return u.np.aoe ? '全体' : '単体'
}
