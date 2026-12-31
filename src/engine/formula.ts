// ダメージと NP 獲得量の計算式。
// ゲーム内部は 32bit 浮動小数で計算するので、演算ごとに Math.fround で丸める。
// 式と演算の順番は Atlas Academy の解説（fgo-docs の battle/damage・battle/np）と、
// 実機と照合済みの Chaldea のシミュレータに合わせている。検証は __tests__/formula.test.ts で行う。
import type { CardType } from './types'

const f = Math.fround

/** 千分率の値を倍率にする（1000 → 1.0）。32bit 浮動小数に丸める */
function mod(v: number): number {
  return f(0.001 * v)
}
function mul(...xs: number[]): number {
  let r = xs[0]
  for (let i = 1; i < xs.length; i++) r = f(r * xs[i])
  return r
}
const add = (a: number, b: number) => f(a + b)
const sub = (a: number, b: number) => f(a - b)

/** カードのダメージ補正（千分率）。index 0 = 1 枚目。宝具は 1 枚目の値を使う */
/** 攻撃に使うカード。extra = Extra Attack */
export type AttackCard = CardType | 'extra'

const ADJUST_ATK: Record<AttackCard, number[]> = {
  buster: [1500, 1800, 2100],
  arts: [1000, 1200, 1400],
  quick: [800, 960, 1120],
  extra: [1000, 1000, 1000],
}
/** カードの NP 獲得補正（千分率） */
const ADJUST_TD_GAUGE: Record<AttackCard, number[]> = {
  buster: [0, 0, 0],
  arts: [3000, 4500, 6000],
  quick: [1000, 1500, 2000],
  extra: [1000, 1000, 1000],
}
/** 1st カードボーナス（Buster はダメージ、Arts は NP 獲得） */
const FIRST_BUSTER_ATK = 500
const FIRST_ARTS_TD_GAUGE = 1000
const ATTACK_RATE = 230
const CRITICAL_ATTACK_RATE = 2000
const CRITICAL_TD_POINT_RATE = 2000
const OVERKILL_NP_RATE = 1500

export interface DamageParams {
  attack: number
  /** 宝具倍率（千分率）。通常カードは 1000 */
  damageRate: number
  /** 宝具の特攻倍率（千分率）。特攻なしは 1000 */
  npSpecificAttackRate: number
  /** 以下 3 つは千分率 */
  classAttackRate: number
  classAdvantage: number
  attributeAdvantage: number
  isNp: boolean
  card: AttackCard
  /** Extra Attack の倍率（千分率。通常 2000、同じ色の 3 枚（ブレイブチェイン）のあとは 3500）。それ以外は 1000 */
  extraRate: number
  /** 通常カードの位置 1〜3（宝具は無視） */
  chainPos: number
  firstCard: CardType | null
  critical: boolean
  /** 以下 4 つは 1000 = 補正なし */
  cardBuff: number
  cardResist: number
  attackBuff: number
  defenseBuff: number
  /** 以下は 0 = 補正なし（千分率） */
  damageBuff: number
  damageDefBuff: number
  criticalDamageBuff: number
  npDamageBuff: number
  npDamageDefBuff: number
  specialDamageBuff: number
  specialDefenseBuff: number
  /** 固定値の加算（与ダメージプラス）と、敵側の被ダメージ加算（カットは負の値） */
  damageAdditionBuff: number
  damageReceiveAdditionBuff: number
  /** 乱数（千分率）。最低値は 900 */
  random: number
  /** 宝具・カードの hit 配分の合計（通常は 100） */
  totalHits: number
}

export const DAMAGE_DEFAULTS = {
  damageRate: 1000,
  npSpecificAttackRate: 1000,
  classAttackRate: 1000,
  classAdvantage: 1000,
  attributeAdvantage: 1000,
  isNp: false,
  extraRate: 1000,
  chainPos: 1,
  firstCard: null,
  critical: false,
  cardBuff: 1000,
  cardResist: 1000,
  attackBuff: 1000,
  defenseBuff: 1000,
  damageBuff: 0,
  damageDefBuff: 0,
  criticalDamageBuff: 0,
  npDamageBuff: 0,
  npDamageDefBuff: 0,
  specialDamageBuff: 0,
  specialDefenseBuff: 0,
  damageAdditionBuff: 0,
  damageReceiveAdditionBuff: 0,
  random: 900,
  totalHits: 100,
} satisfies Omit<DamageParams, 'attack' | 'card'>

/** 1 枚（宝具 1 回）あたりの総ダメージ。hit への配分は splitHits で行う */
export function calcDamage(p: DamageParams): number {
  const pos = p.isNp ? 0 : Math.min(Math.max(p.chainPos, 1), 3) - 1
  const cardCorrection = mod(ADJUST_ATK[p.card][pos])
  const firstCardBonus = !p.isNp && p.firstCard === 'buster' ? mod(FIRST_BUSTER_ATK) : 0
  const damageTotal = sub(mod(p.damageBuff), mod(p.damageDefBuff))
  const critTotal = p.critical ? mod(p.criticalDamageBuff) : 0
  const npTotal = p.isNp ? sub(mod(p.npDamageBuff), mod(p.npDamageDefBuff)) : 0

  const cardTerm = add(firstCardBonus, mul(cardCorrection, Math.max(sub(add(1, mod(p.cardBuff)), mod(p.cardResist)), 0)))
  const total = mul(
    f(p.attack),
    mul(mod(p.damageRate), mod(1000)),
    cardTerm,
    mod(p.classAttackRate),
    mod(p.classAdvantage),
    mod(p.attributeAdvantage),
    mod(p.random),
    mod(ATTACK_RATE),
    Math.max(sub(add(1, mod(p.attackBuff)), mod(p.defenseBuff)), 0),
    p.critical ? mod(CRITICAL_ATTACK_RATE) : 1,
    p.extraRate === 1000 ? 1 : mod(p.extraRate), // Extra Attack の補正（宝具・通常カードでは 1）
    Math.max(sub(1, mod(p.specialDefenseBuff)), 0),
    Math.max(add(add(add(1, damageTotal), critTotal), npTotal), f(0.001)),
    Math.max(add(1, mod(p.specialDamageBuff)), f(0.001)),
    mod(p.npSpecificAttackRate),
    f(p.totalHits / 100),
  )
  const withAdd = add(add(total, f(p.damageAdditionBuff)), f(p.damageReceiveAdditionBuff))
  return Math.floor(Math.max(withAdd, 0))
}

/** 総ダメージを hit 配分に分ける。最後の hit に端数をまとめる（合計は総ダメージと一致する） */
export function splitHits(total: number, hits: number[]): number[] {
  const sum = hits.reduce((s, h) => s + h, 0)
  if (hits.length === 0 || sum === 0) return [total]
  let remaining = total
  return hits.map((h, i) => {
    const d = i < hits.length - 1 ? Math.floor((total * h) / sum) : remaining
    remaining -= d
    return d
  })
}

export interface NpGainParams {
  /** 攻撃側の NP 獲得率（1/100 %。例：0.51% → 51） */
  attackerNpCharge: number
  /** 敵側の NP 獲得補正（千分率。キャスター 1200 など） */
  defenderNpRate: number
  isNp: boolean
  card: AttackCard
  chainPos: number
  firstCard: CardType | null
  critical: boolean
  /** 以下は 1000 = 補正なし */
  cardBuff: number
  cardResist: number
  npGainBuff: number
  /** 敵側の被攻撃時 NP 獲得補正 */
  cardAttackNpRate: number
  isOverkill: boolean
}

export const NP_GAIN_DEFAULTS = {
  defenderNpRate: 1000,
  isNp: false,
  chainPos: 1,
  firstCard: null,
  critical: false,
  cardBuff: 1000,
  cardResist: 1000,
  npGainBuff: 1000,
  cardAttackNpRate: 1000,
  isOverkill: false,
} satisfies Omit<NpGainParams, 'attackerNpCharge' | 'card'>

/** 1 hit あたりの NP 獲得量（10000 = 100%） */
export function calcNpGain(p: NpGainParams): number {
  const pos = p.isNp ? 0 : Math.min(Math.max(p.chainPos, 1), 3) - 1
  const cardCorrection = mod(ADJUST_TD_GAUGE[p.card][pos])
  const firstCardBonus = !p.isNp && p.firstCard === 'arts' ? mod(FIRST_ARTS_TD_GAUGE) : 0
  const cardTerm = add(firstCardBonus, mul(cardCorrection, Math.max(sub(add(1, mod(p.cardBuff)), mod(p.cardResist)), 0)))
  const before = mul(
    f(p.attackerNpCharge),
    p.critical ? mod(CRITICAL_TD_POINT_RATE) : 1,
    mod(p.defenderNpRate),
    cardTerm,
    mod(p.npGainBuff),
    mod(p.cardAttackNpRate),
  )
  const overkill = p.isOverkill ? mod(OVERKILL_NP_RATE) : 1
  return Math.floor(mul(f(Math.floor(before)), overkill))
}

/** カードごとのスター発生率の基本値（千分率）。Extra Attack は 1000 */
const STAR_RATE_CARD: Record<AttackCard, number> = { buster: 100, arts: 0, quick: 800, extra: 1000 }

export interface StarDropParams {
  /** サーヴァントのスター発生率（千分率） */
  starGen: number
  card: AttackCard
  /** 通常カードの位置 0〜2（宝具・Extra Attack は 0）。1 枚ごとに +10% */
  position: number
  /** スター発生率アップのバフの合計（千分率） */
  buff: number
  /** 敵のスター発生補正（千分率の加算） */
  enemyMod: number
  critical: boolean
  overkill: boolean
}

/** 1 hit あたりのスター発生率（千分率、0〜3000） */
export function starDropRate(p: StarDropParams): number {
  const cardRate = Math.floor((STAR_RATE_CARD[p.card] * (1000 + 100 * p.position)) / 1000)
  const r = p.starGen + cardRate + p.buff + p.enemyMod + (p.critical ? 200 : 0) + (p.overkill ? 300 : 0)
  return Math.min(3000, Math.max(0, r))
}

/** hit ごとの発生率（千分率）の合計から出る、スターの期待値の切り捨て（確定の数ではない） */
export function starsFromRates(rates: number[]): number {
  return Math.floor(rates.reduce((s, r) => s + r, 0) / 1000)
}
