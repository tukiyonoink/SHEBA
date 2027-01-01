// デバフかどうか。
import type { QcBuff } from '../../calc/questCalc'

export const isDebuff = (b: QcBuff) => /^(down|sub)|donot|reduceHp/.test(b.type)
