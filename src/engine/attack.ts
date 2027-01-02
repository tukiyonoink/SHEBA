import { RAND_MIN, type ActiveBuff, type EnemyState, type UnitState } from './battleTypes'
import { calcDamage, calcNpGain, DAMAGE_DEFAULTS, NP_GAIN_DEFAULTS, type AttackCard } from './formula'
import { CARD_TRAIT, matchTraits, type CardType, type Condition, type EnemySpec, type RelationOverride, type Relations, type SimOptions } from './types'

/** クラスの特性 ID（クラスを変える効果で使う。表に無いクラスには変えられない） */
export const CLASS_TRAIT: Record<string, number> = {
  saber: 100, lancer: 101, archer: 102, rider: 103, caster: 104, assassin: 105, berserker: 106, shielder: 107, ruler: 108,
  alterEgo: 109, avenger: 110, moonCancer: 115, foreigner: 117, pretender: 120,
}
export interface Ctx {
  rel: Relations
  opts: SimOptions
  field: Set<number>
  turn: number
  /** 「スターが〇個以上」の条件に使う数 */
  stars: number
}
/** 「水辺か虚数空間のフィールド」という 1 つの特性（礼装の条件に使われる。クエストの特性には入っていない） */
export const SHORE_OR_IMAGINARY = 2732
export function condOk(c: Condition, selfTraits: Set<number>, opTraits: Set<number>, holderTraits: Set<number>, stars: number): boolean {
  if (c.minStars !== undefined && stars < c.minStars) return false
  const self = (t: number) => selfTraits.has(t) || (t === SHORE_OR_IMAGINARY && (holderTraits.has(2039) || holderTraits.has(2730)))
  if (!matchTraits(self, c.self, c.any ? 'any' : c.selfAnd ? 'and' : undefined)) return false
  if (!matchTraits((t) => opTraits.has(t), c.op, c.any ? 'any' : c.opAnd ? 'and' : undefined)) return false
  if (c.holder.length) {
    const has = matchTraits((t) => holderTraits.has(t), c.holder, c.holderAnd ? 'and' : undefined)
    if (c.holderNegative ? has : !has) return false
  }
  return true
}
export const signCache = new Map<string, number>()
export function buffSign(type: string): number {
  let v = signCache.get(type)
  if (v === undefined) {
    v = /^(down|sub)/.test(type) ? -1 : 1
    signCache.set(type, v)
  }
  return v
}
/** 条件を満たすバフの合計値（1000 = 100%）。使ったカウント制バフを used に入れる */
export function sumBuffs(
  buffs: ActiveBuff[],
  types: readonly string[],
  selfTraits: Set<number>,
  opTraits: Set<number>,
  holderTraits: Set<number>,
  turn: number,
  stars: number,
  used?: Set<ActiveBuff>): number {
  let total = 0
  for (const b of buffs) {
    if (b.until < turn || b.count === 0) continue
    if (!types.includes(b.buffType)) continue
    if (!condOk(b.cond, selfTraits, opTraits, holderTraits, stars)) continue
    // down〜 と sub〜（ダメージカット等）は、値が正でも減らす効果
    total += buffSign(b.buffType) * b.value
    if (used && b.count > 0) used.add(b)
  }
  return total
}
export function clamp(v: number, lo: number, hi: number) {
  return Math.min(Math.max(v, lo), hi)
}
/** 元の特性に、働いているバフが付与（grants）・除去（revokes）する特性を反映する */
export function effTraits(traits: Set<number>, buffs: ActiveBuff[], turn: number): Set<number> {
  const s = new Set(traits)
  for (const b of buffs) if (b.grants && b.until >= turn && b.count !== 0) for (const t of b.grants) s.add(t)
  for (const b of buffs) if (b.revokes && b.until >= turn && b.count !== 0) for (const t of b.revokes) s.delete(t)
  return s
}
export function withField(traits: Set<number>, field: Set<number>, buffs: ActiveBuff[] = [], turn = 0): Set<number> {
  const s = effTraits(traits, buffs, turn)
  for (const t of field) s.add(t)
  return s
}
export interface AttackParams {
  card: AttackCard
  /** Extra Attack の倍率（千分率） */
  extraRate?: number
  /** 固定値の加算（バスターチェイン） */
  flatAdd?: number
  isNp: boolean
  npMultiplier: number // 1000 = 100%
  superCorrection: number // 1000 = 1.0
  pierce: boolean
  /** 全体攻撃になるカードの、ダメージと NP 獲得の倍率（千分率） */
  damageRate?: number
  npRate?: number
  position: number // 0-based（通常カードのみ）
  firstCard: CardType | null
  /** NP 獲得の 1 枚目ボーナスの判定（省略は firstCard。マイティチェインは全色のボーナスが付く） */
  npFirstCard?: CardType | null
  crit: boolean
}
export function attackTraits(u: UnitState, p: AttackParams, turn: number): Set<number> {
  const s = effTraits(u.traits, u.buffs, turn)
  s.add(CARD_TRAIT[p.card])
  s.add(p.isNp ? CARD_TRAIT.np : 4008)
  return s
}
/** 敵の常時効果を、戦闘開始時から付いているバフにする */
export function enemyPassiveBuffs(spec: EnemySpec, traits: Set<number>): ActiveBuff[] {
  const out: ActiveBuff[] = []
  for (const p of spec.passives ?? []) {
    if (p.rate < 1000) continue
    if (!matchTraits((t) => traits.has(t), p.targetTraits)) continue
    out.push({ buffType: p.buffType, value: p.value, until: Infinity, count: p.count, cond: p.cond, relations: p.relations, label: p.label, passive: p.passive })
  }
  return out
}
/** クラス相性。敵のクラス相性上書きがあれば反映する */
export function classTriangle(u: UnitState, e: EnemyState, rel: Relations, selfT: Set<number>, holderT: Set<number>, stars: number): number {
  let rate = rel.classRelation[u.spec.className]?.[e.spec.className] ?? 1000
  for (const b of e.buffs) {
    if (b.buffType !== 'overwriteClassRelation' || b.count === 0) continue
    if (!condOk(b.cond, e.traits, selfT, holderT, stars)) continue
    rate = overwriteRelation(rate, b.relations, u.spec.className, e.spec.className)
  }
  return rate
}
/** クラス相性の上書き（敵の「対〇〇の防御相性」など）を反映する */

export function overwriteRelation(rate: number, relations: RelationOverride[] | undefined, atkClass: string, defClass: string): number {
  for (const r of relations ?? []) {
    if (r.atkClass !== atkClass || r.defClass !== defClass) continue
    rate = r.type === 'force' ? r.rate : r.type === 'min' ? Math.min(rate, r.rate) : Math.max(rate, r.rate)
  }
  return rate
}
/** 攻撃 1 回分の計算条件を、バフ・相性から組み立てる（最低乱数） */
export function computeAttack(u: UnitState, e: EnemyState, p: AttackParams, ctx: Ctx, used: Set<ActiveBuff>) {
  const selfT = attackTraits(u, p, ctx.turn)
  const holderT = withField(u.traits, ctx.field, u.buffs, ctx.turn)
  const enemyHolderT = withField(e.traits, ctx.field, e.buffs, ctx.turn)
  const t = ctx.turn
  const enemyT = effTraits(e.traits, e.buffs, t)
  const mine = (types: readonly string[]) => sumBuffs(u.buffs, types, selfT, enemyT, holderT, t, ctx.stars, used)
  const theirs = (types: readonly string[]) => sumBuffs(e.buffs, types, enemyT, selfT, enemyHolderT, t, ctx.stars)

  // カードのダメージ補正は commandAtk（upCommandatk / upCommandall）、
  // NP 獲得の補正は commandNpAtk（upCommandnp / upCommandall）
  const cardAtk = clamp(mine(['upCommandall', 'downCommandall', 'upCommandatk', 'downCommandatk']), -1000, 4000)
  const cardNp = clamp(mine(['upCommandall', 'downCommandall', 'upCommandnp', 'downCommandnp']), -1000, 4000)
  const resistAtk = theirs(['upDefencecommandall', 'downDefencecommandall', 'upDefenceCommanddamage', 'downDefenceCommanddamage'])
  const resistNp = theirs(['upDefencecommandall', 'downDefencecommandall', 'upDefenceCommandnp', 'downDefenceCommandnp'])
  const atkBuff = clamp(mine(['upAtk', 'downAtk']), -1000, 4000)
  let defBuff = clamp(theirs(['upDefence', 'downDefence']), -1000, Infinity)
  const pierce = p.pierce || u.buffs.some((b) => b.buffType === 'pierceDefence' && b.until >= t && b.count !== 0)
  if (pierce && defBuff > 0) defBuff = 0
  const power = clamp(
    mine([
      'upDamage',
      'downDamage',
      'upDamageIndividuality',
      'downDamageIndividuality',
      'upDamageIndividualityActiveonly',
      'downDamageIndividualityActiveonly',
    ]),
    -1000,
    10000
  )
  // 宝具威力アップブースト：宝具威力アップ（正の値）が (1000 + ブースト) / 1000 倍になる
  const npUp = p.isNp ? mine(['upNpdamage']) : 0
  const npBoost = p.isNp && npUp > 0 ? Math.max(mine(['boostNpdamage']), 0) : 0
  const npDmg = p.isNp ? clamp(Math.floor((npUp * (1000 + npBoost)) / 1000) + mine(['downNpdamage']), -1000, 5000) : 0
  // 敵の「クリティカル威力耐性ダウン」（沖田総司の宝具）は、クリティカル威力アップと同じ枠に足す
  const critDmg = p.crit ? clamp(mine(['upCriticaldamage', 'downCriticaldamage']) - theirs(['upDefenceCriticaldamage', 'downDefenceCriticaldamage']), -1000, 5000) : 0
  const special = mine(['upDamageSpecial'])
  const flat = mine(['addDamage', 'subDamage'])
  const npGainBuff = clamp(mine(['upDropnp', 'downDropnp']), -1000, 4000)

  const npDef = p.isNp ? theirs(['upDefenceNpdamage', 'downDefenceNpdamage']) : 0
  const specialDef = theirs(['upSpecialdefence', 'downSpecialdefence'])
  const receive = theirs(['addSelfdamage', 'subSelfdamage'])

  const rel = ctx.rel
  const damage = calcDamage({
    ...DAMAGE_DEFAULTS,
    attack: u.atk,
    card: p.card,
    damageRate: p.isNp ? p.npMultiplier : (p.damageRate ?? 1000),
    npSpecificAttackRate: p.superCorrection,
    classAttackRate: rel.classAttackRate[u.spec.className] ?? 1000,
    classAdvantage: classTriangle(u, e, rel, selfT, enemyHolderT, ctx.stars),
    attributeAdvantage: rel.attributeRelation[u.spec.attribute]?.[e.spec.attribute] ?? 1000,
    isNp: p.isNp,
    chainPos: p.position + 1,
    firstCard: p.firstCard,
    critical: p.crit,
    cardBuff: 1000 + cardAtk,
    cardResist: 1000 + resistAtk,
    attackBuff: 1000 + atkBuff,
    defenseBuff: 1000 + defBuff,
    damageBuff: power,
    criticalDamageBuff: critDmg,
    npDamageBuff: npDmg,
    npDamageDefBuff: npDef,
    specialDamageBuff: special,
    specialDefenseBuff: specialDef,
    extraRate: p.extraRate ?? 1000,
    damageAdditionBuff: flat + (p.flatAdd ?? 0),
    damageReceiveAdditionBuff: receive,
    random: Math.round((ctx.opts.randomRate ?? RAND_MIN) * 1000),
    totalHits: 100,
  })
  const gain = (charge: number, overkill: boolean) => calcNpGain({
    ...NP_GAIN_DEFAULTS,
    attackerNpCharge: p.npRate === undefined ? charge : Math.floor((charge * p.npRate) / 1000),
    defenderNpRate: e.spec.tdRate,
    isNp: p.isNp,
    card: p.card,
    chainPos: p.position + 1,
    firstCard: p.npFirstCard !== undefined ? p.npFirstCard : p.firstCard,
    critical: p.crit,
    cardBuff: 1000 + cardNp,
    cardResist: 1000 + resistNp,
    npGainBuff: 1000 + npGainBuff,
    isOverkill: overkill,
  })
  return { damage, gain }
}
/** 最大 HP（最大 HP アップの状態を含む） */
export function maxHp(u: UnitState, turn: number): number {
  return u.baseHp + u.buffs.reduce((n, b) => (b.buffType === 'addMaxhp' && b.until >= turn && b.count !== 0 ? n + b.value : n), 0)
}
export interface EnemyAttackParams {
  card: CardType
  isNp: boolean
  /** 宝具の倍率（千分率） */
  npMultiplier?: number
  superCorrection?: number
  pierce?: boolean
  crit?: boolean
}
/**
 * 敵からこちらへの攻撃 1 回分のダメージ。攻撃する側が敵になるだけで、式はこちらの攻撃と同じ（チェインと 1 枚目の補正は無い）。
 * 乱数は、こちらの与ダメージと逆の端にする（最低なら敵は最高）
 */
export function computeEnemyAttack(e: EnemyState, u: UnitState, p: EnemyAttackParams, ctx: Ctx, used: Set<ActiveBuff>): number {
  const t = ctx.turn
  const selfT = effTraits(e.traits, e.buffs, t)
  selfT.add(CARD_TRAIT[p.card])
  selfT.add(p.isNp ? CARD_TRAIT.np : 4008)
  const opT = effTraits(u.traits, u.buffs, t)
  const enemyHolderT = withField(e.traits, ctx.field, e.buffs, t)
  const holderT = withField(u.traits, ctx.field, u.buffs, t)
  const mine = (types: readonly string[]) => sumBuffs(e.buffs, types, selfT, opT, enemyHolderT, t, ctx.stars, used)
  const theirs = (types: readonly string[]) => sumBuffs(u.buffs, types, opT, selfT, holderT, t, ctx.stars, used)

  let defBuff = clamp(theirs(['upDefence', 'downDefence']), -1000, Infinity)
  const pierce = p.pierce || e.buffs.some((b) => b.buffType === 'pierceDefence' && b.until >= t && b.count !== 0)
  if (pierce && defBuff > 0) defBuff = 0
  let advantage = ctx.rel.classRelation[e.spec.className]?.[u.spec.className] ?? 1000
  for (const b of u.buffs)
    if (b.buffType === 'overwriteClassRelation' && b.count !== 0 && b.until >= t) advantage = overwriteRelation(advantage, b.relations, e.spec.className, u.spec.className)

  return calcDamage({
    ...DAMAGE_DEFAULTS,
    attack: e.spec.atk ?? 0,
    card: p.card,
    damageRate: p.isNp ? (p.npMultiplier ?? 1000) : 1000,
    npSpecificAttackRate: p.superCorrection ?? 1000,
    classAttackRate: ctx.rel.classAttackRate[e.spec.className] ?? 1000,
    classAdvantage: advantage,
    attributeAdvantage: ctx.rel.attributeRelation[e.spec.attribute]?.[u.spec.attribute] ?? 1000,
    isNp: p.isNp,
    critical: !!p.crit,
    cardBuff: 1000 + mine(['upCommandall', 'downCommandall', 'upCommandatk', 'downCommandatk']),
    cardResist: 1000 + theirs(['upDefencecommandall', 'downDefencecommandall', 'upDefenceCommanddamage', 'downDefenceCommanddamage']),
    attackBuff: 1000 + clamp(mine(['upAtk', 'downAtk']), -1000, 4000),
    defenseBuff: 1000 + defBuff,
    damageBuff: mine(['upDamage', 'downDamage', 'upDamageIndividuality', 'downDamageIndividuality', 'upDamageIndividualityActiveonly']),
    criticalDamageBuff: p.crit ? mine(['upCriticaldamage', 'downCriticaldamage']) - theirs(['upDefenceCriticaldamage', 'downDefenceCriticaldamage']) : 0,
    npDamageBuff: p.isNp ? mine(['upNpdamage', 'downNpdamage']) : 0,
    npDamageDefBuff: p.isNp ? theirs(['upDefenceNpdamage', 'downDefenceNpdamage']) : 0,
    specialDamageBuff: mine(['upDamageSpecial']),
    specialDefenseBuff: theirs(['upSpecialdefence', 'downSpecialdefence']),
    damageAdditionBuff: mine(['addDamage', 'subDamage']),
    damageReceiveAdditionBuff: theirs(['addSelfdamage', 'subSelfdamage']),
    random: Math.round((2 - (ctx.opts.randomRate ?? RAND_MIN)) * 1000),
    totalHits: 100,
  })
}
