// 手動計算機（src/ui/CalcTab.tsx）の計算。入力欄は文字列（空欄 = 0）、バフは％。
import { calcDamage, DAMAGE_DEFAULTS, splitHits } from './engine/formula'
import type { AttackCard } from './engine/formula'

export interface ManualInput {
  atk: string
  fou: string
  ceAtk: string
  rate: string
  flat: string
  card: AttackCard
  classAdv: string
  attrAdv: string
  atkUp: string
  defDown: string
  cardUp: string
  cardDown: string
  npUp: string
  npDown: string
  boost: boolean
  special: string
  specialRes: string
  spNp: string
  power: string
  hits: number[]
}

const num = (s: string) => {
  const v = Number(s)
  return Number.isFinite(v) ? v : 0
}

/**
 * 宝具 1 回の総ダメージと hit ごとの内訳。random は千分率（900 / 1000 / 1100）、classRate はクラス補正（千分率）。
 * boost = 宝具威力アップを 2 倍にする（宝具バフの上限 500%）。
 */
export function calcManual(c: ManualInput, random: number, classRate = 1000) {
  const npUp = Math.min(c.boost ? num(c.npUp) * 2 : num(c.npUp), 500)
  const total = calcDamage({
    ...DAMAGE_DEFAULTS,
    attack: num(c.atk) + num(c.fou) + num(c.ceAtk),
    card: c.card,
    isNp: true,
    damageRate: Math.round(num(c.rate) * 10),
    npSpecificAttackRate: Math.round(num(c.spNp) * 10) || 1000,
    classAttackRate: classRate,
    classAdvantage: Math.round(num(c.classAdv) * 1000),
    attributeAdvantage: Math.round(num(c.attrAdv) * 1000),
    attackBuff: Math.round(1000 + num(c.atkUp) * 10),
    defenseBuff: Math.round(1000 - num(c.defDown) * 10),
    cardBuff: Math.round(1000 + num(c.cardUp) * 10),
    cardResist: Math.round(1000 - num(c.cardDown) * 10),
    npDamageBuff: Math.round(npUp * 10),
    npDamageDefBuff: Math.round(-num(c.npDown) * 10),
    specialDamageBuff: Math.round(num(c.special) * 10),
    specialDefenseBuff: Math.round(num(c.specialRes) * 10),
    damageBuff: Math.round(num(c.power) * 10),
    damageAdditionBuff: num(c.flat),
    random,
    totalHits: 100,
  })
  return { total, hits: splitHits(total, c.hits.length ? c.hits : [100]) }
}
