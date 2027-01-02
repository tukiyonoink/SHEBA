// 敵のターン（クエスト計算だけで使う。行動は画面で選ぶ）と、ターン終了時の HP の増減。
import { clamp, computeEnemyAttack, condOk, effTraits, maxHp, sumBuffs, withField } from './attack'
import type { Battle } from './battle'
import { gaugeMax, type ActiveBuff, type EnemyState } from './battleTypes'
import { splitHits } from './formula'
import { matchTraits, type CardType, type EnemyEffect } from './types'

export type EnemyAction =
  | { kind: 'attack'; card: CardType; crit?: boolean; target?: number }
  | { kind: 'skill'; skill: number; target?: number }
  | { kind: 'np'; target?: number }

export interface EnemyHit {
  /** units の番号 */
  unit: number
  damage: number
  hp: number
  maxHp: number
  /** 受けて増えた NP（10000 = 100%） */
  np: number
  note?: '無敵' | '回避' | 'ガッツ' | '戦闘不能'
}
export interface EnemyActionResult {
  hits: EnemyHit[]
  /** 実行できなかった理由 */
  error?: string
}

/** 敵の通常攻撃のヒット配分（カードの色ごと）。分からなければ 1 ヒット */
export type EnemyHits = Partial<Record<CardType, number[]>>

const active = (b: ActiveBuff, turn: number) => b.until >= turn && b.count !== 0

/** こちらからの攻撃でなく敵が付けたもののうち、弱体の扱いにする状態 */
const DEBUFF_TYPES = new Set(['donotAct', 'donotNoble', 'donotSkill', 'reduceHp', 'addSelfdamage', 'donotRecovery'])
export const isEnemyDebuff = (type: string) => DEBUFF_TYPES.has(type) || /^(down|sub)/.test(type)

/** ターゲット集中が付いている前衛。いなければ先頭 */
export function defaultFoeTarget(battle: Battle): number | undefined {
  const t = battle.ctx.turn
  const hate = (i: number) => battle.units[i].buffs.reduce((n, b) => (b.buffType === 'upHate' && active(b, t) ? n + b.value : n), 0)
  return [...battle.front].sort((a, b) => hate(b) - hate(a))[0]
}

function attackUnit(battle: Battle, en: EnemyState, i: number, p: Parameters<typeof computeEnemyAttack>[2], hits: number[]): EnemyHit {
  const t = battle.ctx.turn
  const u = battle.units[i]
  const has = (type: string) => en.buffs.some((b) => b.buffType === type && active(b, t))
  const used = new Set<ActiveBuff>()
  const attackerT = effTraits(en.traits, en.buffs, t)
  const dodge = (types: string[]) =>
    u.buffs.find((b) => types.includes(b.buffType) && active(b, t) && (!b.cond.op.length || condOk(b.cond, effTraits(u.traits, u.buffs, t), attackerT, withField(u.traits, battle.ctx.field, u.buffs, t), battle.ctx.stars)))
  const invincible = has('pierceInvincible') ? undefined : dodge(['invincible', 'specialInvincible'])
  const avoid = invincible || has('pierceInvincible') || has('breakAvoidance') ? undefined : dodge(['avoidance', 'avoidanceIndividuality'])
  const block = invincible ?? avoid
  if (block) used.add(block)
  const damage = block ? 0 : computeEnemyAttack(en, u, p, battle.ctx, used)
  battle.consume(used)

  // 受けたときの NP 獲得（回避・無敵でも入る）
  const rate = 1000 + sumBuffs(u.buffs, ['upDropnp', 'downDropnp', 'upDamagedropnp', 'downDamagedropnp'], effTraits(u.traits, u.buffs, t), attackerT, withField(u.traits, battle.ctx.field, u.buffs, t), t, battle.ctx.stars)
  const perHit = Math.floor(((u.spec.defNpGain ?? 0) * (en.spec.tdAttackRate ?? 1000) * Math.max(rate, 0)) / 1_000_000)
  let np = 0
  let dealt = 0
  for (const d of splitHits(damage, hits)) {
    dealt += d
    np += dealt > u.hp ? Math.floor(perHit * 1.5) : perHit
  }
  const before = u.gauge
  u.gauge = clamp(u.gauge + np, 0, gaugeMax(u))
  const max = maxHp(u, t)
  const hit: EnemyHit = { unit: i, damage, hp: u.hp, maxHp: max, np: u.gauge - before, ...(invincible ? { note: '無敵' as const } : avoid ? { note: '回避' as const } : {}) }
  if (u.baseHp) {
    u.hp -= damage
    if (u.hp <= 0) {
      const back = battle.guts(u.buffs, max)
      u.hp = back ?? 0
      hit.note = back === undefined ? '戦闘不能' : 'ガッツ'
      if (back === undefined) battle.leave(i, 'death')
    }
    hit.hp = u.hp
  }
  return hit
}

/** スキル・宝具の、攻撃でない効果を 1 つ適用する */
function applyFoeEffect(battle: Battle, en: EnemyState, e: Exclude<EnemyEffect, { kind: 'damage' }>, target: number | undefined) {
  const t = battle.ctx.turn
  const foes = e.side === 'self' ? [en] : e.side === 'party' ? battle.aliveEnemies() : []
  const allies = e.side === 'all' ? [...battle.front] : e.side === 'one' && target !== undefined ? [target] : []
  if (e.kind === 'charge') {
    for (const x of foes) x.charge = clamp(x.charge + e.value, 0, x.spec.chargeTurn ?? 0)
  } else if (e.kind === 'hp') {
    for (const x of foes) x.hp = clamp(x.hp + (e.per ? Math.floor((x.spec.hp * e.value) / 1000) : e.value), Math.min(x.hp, 1), x.spec.hp)
    for (const i of allies) {
      const u = battle.units[i]
      u.hp = clamp(u.hp + (e.per ? Math.floor((maxHp(u, t) * e.value) / 1000) : e.value), Math.min(u.hp, 1), maxHp(u, t))
    }
  } else if (e.kind === 'np') {
    for (const i of allies) battle.units[i].gauge = clamp(battle.units[i].gauge + e.value, 0, gaugeMax(battle.units[i]))
  } else if (e.kind === 'remove') {
    for (const x of foes) x.buffs = x.buffs.filter((b) => b.byEnemy || b.passive || !isEnemyDebuff(b.buffType))
    // 強化解除：スキル・宝具で付いた強化を外す（常時効果は残る）
    for (const i of allies) battle.units[i].buffs = battle.units[i].buffs.filter((b) => b.innate || b.passive || !b.source || b.byEnemy || isEnemyDebuff(b.buffType))
  } else {
    // 敵のターンに付いた状態は、次の自分のターンから数える
    const buff: ActiveBuff = {
      buffType: e.buffType,
      value: e.value,
      until: e.turn < 0 ? Infinity : t + e.turn,
      count: e.count,
      cond: e.cond,
      byEnemy: true,
      ...(e.label ? { label: e.label } : {}),
      ...(e.grants ? { grants: e.grants } : {}),
    }
    const ok = (traits: Set<number>) => matchTraits((x) => traits.has(x), e.targetTraits)
    for (const x of foes) if (ok(x.traits)) x.buffs.push({ ...buff })
    for (const i of allies) {
      if (!ok(battle.units[i].traits)) continue
      if (isEnemyDebuff(e.buffType) && battle.avoids(i)) continue
      battle.units[i].buffs.push({ ...buff })
    }
  }
}

/** 敵 1 体の行動 1 回。usedNp には宝具を使った敵が入る */
export function enemyAct(battle: Battle, en: EnemyState, action: EnemyAction, hits: EnemyHits | undefined, usedNp: Set<EnemyState>): EnemyActionResult {
  const t = battle.ctx.turn
  const fail = (error: string) => ({ hits: [], error })
  if (en.hp <= 0) return fail('撃破済み')
  if (!battle.enemies.includes(en)) return fail('控え')
  const has = (type: string) => en.buffs.some((b) => b.buffType === type && active(b, t) && !b.byEnemy)
  if (has('donotAct')) return fail('行動不能')
  const target = action.target !== undefined && battle.front.includes(action.target) ? action.target : defaultFoeTarget(battle)
  if (action.kind === 'attack') {
    if (!en.spec.atk) return fail('敵の攻撃力が分からない')
    if (target === undefined) return fail('対象がいない')
    return { hits: [attackUnit(battle, en, target, { card: action.card, isNp: false, crit: action.crit }, hits?.[action.card] ?? [100])] }
  }
  if (action.kind === 'skill') {
    const skill = en.spec.actions?.[action.skill]
    if (!skill) return fail('スキルがない')
    if (has('donotSkill')) return fail('スキル封印')
    for (const e of skill.effects) if (e.kind !== 'damage') applyFoeEffect(battle, en, e, target)
    return { hits: [] }
  }
  const np = en.spec.np
  if (!np) return fail('宝具がない')
  if (en.spec.chargeTurn && en.charge < en.spec.chargeTurn) return fail('チャージが足りない')
  if (has('donotNoble')) return fail('宝具封印')
  usedNp.add(en)
  en.charge = 0
  const out: EnemyHit[] = []
  for (const e of np.effects) {
    if (e.kind !== 'damage') {
      applyFoeEffect(battle, en, e, target)
      continue
    }
    for (const i of e.side === 'all' ? [...battle.front] : target === undefined ? [] : [target]) {
      if (!battle.front.includes(i)) continue
      const superCorrection = e.superTrait !== undefined && effTraits(battle.units[i].traits, battle.units[i].buffs, t).has(e.superTrait) ? e.superCorrection : 1000
      out.push(attackUnit(battle, en, i, { card: np.card, isNp: true, npMultiplier: e.multiplier, superCorrection, pierce: e.pierce }, np.hits))
    }
  }
  return { hits: out }
}

/** 敵のターンの終わり：宝具を使わなかった敵はチャージが 1 段たまる。毎ターンの HP 回復もここで入る */
export function endEnemyTurn(battle: Battle, usedNp: Set<EnemyState>) {
  for (const en of battle.aliveEnemies()) {
    if (!usedNp.has(en) && en.spec.chargeTurn) en.charge = Math.min(en.spec.chargeTurn, en.charge + 1)
    for (const b of en.buffs) if (b.buffType === 'regainHp' && active(b, battle.ctx.turn)) en.hp = Math.min(en.spec.hp, en.hp + b.value)
  }
}

/** ターン終了時の HP の回復（regainHp）と、継続ダメージ（呪いなど。HP 1 より下がらない） */
export function hpTurnEnd(battle: Battle) {
  const t = battle.ctx.turn
  for (const i of battle.front) {
    const u = battle.units[i]
    if (!u.baseHp) continue
    for (const b of u.buffs) {
      if (!active(b, t)) continue
      if (b.buffType === 'regainHp') u.hp = Math.min(maxHp(u, t), u.hp + b.value)
      else if (b.buffType === 'reduceHp') u.hp = Math.max(Math.min(u.hp, 1), u.hp - b.value)
    }
  }
}
