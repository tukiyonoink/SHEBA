// 必要な NP が足りないと使えないスキル（U-オルガマリー S3 など。SkillSpec.needGauge）
import { describe, expect, it } from 'vitest'
import { simulate } from '../simulate'
import type { Plan } from '../battleTypes'
import type { QuestSpec, Relations, SkillSpec, UnitSpec } from '../types'

const rel: Relations = {
  classAttackRate: { saber: 1000 },
  classRelation: { saber: { saber: 1000 } },
  attributeRelation: { earth: { earth: 1000 } },
}
const skill = (slot: number, value: number, needGauge?: number): SkillSpec => ({
  owner: 'svt', slot, name: `s${slot}`, cooldown: 5, relevant: true, needsTarget: false, ...(needGauge ? { needGauge } : {}),
  effects: [{ kind: 'gainNp', target: 'self', value, rate: 1000, targetTraits: [] }],
})
const unit: UnitSpec = {
  key: 'A', svtId: 1, name: 'A', className: 'saber', attribute: 'earth', traits: [], atk: 10000, cost: 0, isSupport: false,
  cards: ['arts', 'buster', 'quick'],
  cardHits: { arts: [100], buster: [100], quick: [100] },
  cardNpGain: 0,
  np: { name: 'np', card: 'arts', hits: [100], npGain: 0, effectsByOc: Array(5).fill([]), damaging: false, aoe: true },
  npLevel: 1, skills: [skill(0, 10000), skill(1, 2000, 10000)], passives: [], npSeconds: 10, hasCardFix: false,
}
const quest: QuestSpec = { name: 't', fieldTraits: [], waves: [[{ name: 'e', className: 'saber', attribute: 'earth', traits: [], hp: 1, tdRate: 1000 }]] }
const run = (slots: number[]) => {
  const plan: Plan = { units: [unit], ces: [null], mc: null, npOrder: [[]], skillUses: slots.map((slot) => ({ turn: 1, actor: 0, slot })) }
  return simulate(plan, quest, rel, { allowPunch: false, allowCrit: false, overkillOnKillingHit: false, randomRate: 0.9 }).turns[0]
}

describe('必要な NP があるスキル', () => {
  it('NP が足りなければ発動しない', () => {
    const t = run([1, 0])
    expect(t.skills.map((s) => s.slot)).toEqual([0])
    expect(t.gaugesBefore[0]).toBe(10000)
  })
  it('NP を貯めたあとなら発動する', () => {
    expect(run([0, 1]).skills.map((s) => s.slot)).toEqual([0, 1])
  })
})
