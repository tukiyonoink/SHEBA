import { describe, expect, it } from 'vitest'
import { runQuestCalc, type QcEnemyAction, type QcTurn } from '../questCalc'
import type { Effect, EnemySpec, QuestSpec, Relations, UnitSpec } from '../../engine/types'

const rel: Relations = { classAttackRate: { saber: 1000 }, classRelation: {}, attributeRelation: {} }
const opts = { allowPunch: false, allowCrit: true, allowStar: true, overkillOnKillingHit: true, randomRate: 1 }
const cond = { self: [], selfAnd: false, op: [], opAnd: false, holder: [], holderNegative: false }

const unit = (key: string, passives: Effect[] = [], hp = 10000): UnitSpec => ({
  key, svtId: 1, name: key, className: 'saber', attribute: 'earth', traits: [], atk: 1000, hp, defNpGain: 300, cost: 0, isSupport: false,
  cards: ['arts', 'arts', 'buster', 'buster', 'quick'], cardHits: { arts: [100], buster: [100], quick: [100] }, cardNpGain: 100,
  np: { name: 'np', card: 'arts', hits: [100], npGain: 0, effectsByOc: Array(5).fill([]), damaging: false, aoe: false },
  npLevel: 1, skills: [], passives, npSeconds: 10, hasCardFix: false,
})
const enemy: EnemySpec = {
  name: 'e', className: 'saber', attribute: 'earth', traits: [], hp: 1e7, tdRate: 1000, atk: 10000, chargeTurn: 2,
  np: { name: 'enp', card: 'arts', hits: [100], effects: [{ kind: 'damage', side: 'all', multiplier: 3000, pierce: false }] },
}
const quest: QuestSpec = { name: 't', fieldTraits: [], waves: [[enemy]] }
const buff = (buffType: string, value: number, count = -1): Effect => ({ kind: 'buff', target: 'self', buffType, value, turn: -1, count, rate: 1000, cond, targetTraits: [] })
const attack: QcEnemyAction = { enemy: 0, kind: 'attack', card: 'arts' }
const run = (specs: UnitSpec[], actions: QcEnemyAction[][], quest_ = quest) => {
  const turns: QcTurn[] = [...actions, []].map((enemyActions, i) => ({ id: `t${i}`, wave: 0, skills: [], cards: [], target: 0, enemyActions }))
  return runQuestCalc(specs.map((spec) => ({ uid: spec.key, spec, ce: null })), null, quest_, rel, opts, turns)
}

describe('敵のターン', () => {
  it('通常攻撃：敵の ATK × 0.23 が入り、受けた側の NP が増える。HP は次のターンに引き継ぐ', () => {
    const [a, b] = run([unit('a')], [[attack]])
    expect(a.enemyTurn!.actions[0].hits).toMatchObject([{ uid: 'a', damage: 2300, hp: 7700, np: 300 }])
    expect(b.hp.a).toBe(7700)
    expect(b.gauges.a).toBe(300)
  })

  it('防御力アップとダメージカットを引き、無敵は回数を使い切るまで 0 にする', () => {
    const [a] = run([unit('a', [buff('upDefence', 200), buff('subSelfdamage', 100)])], [[attack]])
    expect(a.enemyTurn!.actions[0].hits[0].damage).toBe(1739) // ゲームと同じ 32bit 小数の切り捨て
    const [b] = run([unit('a', [buff('invincible', 0, 1)])], [[attack, attack]])
    expect(b.enemyTurn!.actions.map((x) => x.hits[0].damage)).toEqual([0, 2300])
  })

  it('ガッツで残り、次は戦闘不能になって控えが入る', () => {
    const specs = [unit('a', [buff('guts', 500, 1)], 100), unit('b'), unit('c'), unit('d')]
    const hit = { ...attack, target: 'a' }
    const [a, b] = run(specs, [[hit, hit]])
    expect(a.enemyTurn!.actions.map((x) => x.hits[0].note)).toEqual(['ガッツ', '戦闘不能'])
    expect(b.front).toEqual(['d', 'b', 'c'])
    expect(b.dead).toEqual(['a'])
  })

  it('チャージは敵のターンごとに 1 段たまり、最大で宝具を使うと 0 に戻る', () => {
    const np: QcEnemyAction = { enemy: 0, kind: 'np' }
    const [a, b, c, d] = run([unit('a'), unit('b')], [[np], [], [np]])
    expect(a.enemyTurn!.actions[0].error).toBe('チャージが足りない')
    expect([a, b, c, d].map((r) => r.enemies[0].charge)).toEqual([0, 1, 2, 0])
    expect(c.enemyTurn!.actions[0].hits.map((h) => h.damage)).toEqual([6900, 6900])
  })

  it('チャージ減少の効果で段数が減る', () => {
    const drain: Effect = { kind: 'charge', target: 'enemyAll', value: -1, rate: 1000 }
    const mc = { key: 'mc', mcId: 1, name: 'mc', level: 10, skills: [{ owner: 'mc' as const, slot: 0, name: 'drain', cooldown: 5, effects: [drain], relevant: false, needsTarget: false }] }
    const turns: QcTurn[] = [0, 1].map((i) => ({ id: `t${i}`, wave: 0, skills: i === 1 ? [{ actor: 'mc', slot: 0, enemy: 0 }] : [], cards: [], target: 0 }))
    const r = runQuestCalc([{ uid: 'a', spec: unit('a'), ce: null }], mc, quest, rel, opts, turns)
    expect(r[1].enemies[0].charge).toBe(0)
  })

  it('同じ wave に次のターンが無ければ、敵のターンは無い', () => {
    const [a] = run([unit('a')], [])
    expect(a.enemyTurn).toBeUndefined()
  })
})
