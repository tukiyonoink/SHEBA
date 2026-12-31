// 宝具威力アップブースト（buffRate）の確認
import { describe, expect, it } from 'vitest'
import { simulate } from '../simulate'
import type { BuffEffect, Effect, Plan, QuestSpec, Relations, UnitSpec } from '../types'

const rel: Relations = {
  classAttackRate: { saber: 1000 },
  classRelation: { saber: { saber: 1000 } },
  attributeRelation: { earth: { earth: 1000 } },
}
const cond = { self: [], selfAnd: false, op: [], opAnd: false, holder: [], holderNegative: false }
const buff = (buffType: string, value: number): BuffEffect => ({
  kind: 'buff', target: 'self', buffType, value, turn: -1, count: -1, rate: 1000, cond, targetTraits: [],
})
const startFull: Effect = { kind: 'gainNp', target: 'self', value: 10000, rate: 1000, targetTraits: [] }
const np: Effect = { kind: 'damage', target: 'enemyAll', funcType: 'damageNp', multiplier: 4500, pierce: false }

function dmg(passives: Effect[]) {
  const u: UnitSpec = {
    key: 'A', svtId: 1, name: 'A', className: 'saber', attribute: 'earth', traits: [], atk: 10000, cost: 1, isSupport: false,
    cards: ['arts', 'buster', 'quick'], cardHits: { arts: [100], buster: [100], quick: [100] }, cardNpGain: 100,
    np: { name: 'np', card: 'arts', hits: [100], npGain: 0, effectsByOc: Array(5).fill([np]), damaging: true, aoe: true },
    npLevel: 1, skills: [], passives: [startFull, ...passives], npSeconds: 10, hasCardFix: false,
  }
  const quest: QuestSpec = {
    name: 't', fieldTraits: [],
    waves: [[{ name: 'e', className: 'saber', attribute: 'earth', traits: [], hp: 10_000_000, tdRate: 1000 }]],
  }
  const plan: Plan = { units: [u, u, u], ces: [null, null, null], mc: null, npOrder: [[0]], skillUses: [] }
  const r = simulate(plan, quest, rel, { allowPunch: false, allowCrit: false, overkillOnKillingHit: false, maxNpPerWave: 1, skillSeconds: 2, punchSeconds: 2 } as never)
  return r.turns[0].nps[0].targets[0].damage
}

describe('宝具威力アップブースト', () => {
  it('宝具威力アップの値が増える（+30% → +60%）', () => {
    const base = dmg([])
    const up = dmg([buff('upNpdamage', 300)])
    const boosted = dmg([buff('upNpdamage', 300), buff('boostNpdamage', 1000)])
    expect(up / base).toBeCloseTo(1.3, 2)
    expect(boosted / base).toBeCloseTo(1.6, 2)
  })
  it('宝具威力アップが無ければ何も起きない', () => {
    expect(dmg([buff('boostNpdamage', 1000)])).toBe(dmg([]))
  })
})
