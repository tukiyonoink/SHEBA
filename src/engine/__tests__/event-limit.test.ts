import { describe, expect, it } from 'vitest'
import { simulate } from '../simulate'
import type { Plan } from '../battleTypes'
import { buildCe } from '../parse/ce'
import { functionToEffects } from '../parse/effects'
import type { BuffEffect, Effect, QuestSpec, Relations, UnitSpec } from '../types'

const rel: Relations = { classAttackRate: { saber: 1000 }, classRelation: { saber: { saber: 1000 } }, attributeRelation: { earth: { earth: 1000 } } }
const opts = { allowPunch: false, allowCrit: false, overkillOnKillingHit: false }
const cond = { self: [], selfAnd: false, op: [], opAnd: false, holder: [], holderNegative: false }

const fn = (quest: number[]) =>
  ({
    funcType: 'addStateShort',
    funcTargetType: 'self',
    functvals: [],
    funcquestTvals: quest.map((id) => ({ id, name: '' })),
    buffs: [{ type: 'upDamage', ckSelfIndv: [], ckOpIndv: [], script: {} }],
    svals: [{ Rate: 1000, Turn: -1, Count: -1, Value: 2000 }],
  }) as never

function unit(passives: Effect[], skills: UnitSpec['skills'] = []): UnitSpec {
  const dmg: Effect[] = [{ kind: 'damage', target: 'enemyAll', funcType: 'damageNp', multiplier: 4500, pierce: false }]
  return {
    key: 'a', svtId: 1, name: 'a', className: 'saber', attribute: 'earth', traits: [], atk: 10000, cost: 0, isSupport: false,
    cards: ['arts', 'buster', 'quick'], cardHits: { arts: [100], buster: [100], quick: [100] }, cardNpGain: 100,
    np: { name: 'np', card: 'arts', hits: [100], npGain: 0, effectsByOc: Array(5).fill(dmg), damaging: true, aoe: true },
    npLevel: 2, skills, passives, npSeconds: 10, hasCardFix: false,
  }
}
const quest = (field: number[]): QuestSpec => ({ name: 't', fieldTraits: field, waves: [[{ name: 'e', className: 'saber', attribute: 'earth', traits: [], hp: 1_000_000, tdRate: 1000 }]] })
const full: Effect = { kind: 'gainNp', target: 'self', value: 10000, rate: 1000, targetTraits: [] }

describe('イベント限定の効果（funcquestTvals）', () => {
  it('そのクエストの特性があるときだけ働く', () => {
    const effs = functionToEffects(fn([777]), { Rate: 1000, Turn: -1, Count: -1, Value: 2000 })
    expect((effs[0] as BuffEffect).cond.holder).toEqual([777])
    const u = unit([full, ...effs])
    const dmg = (field: number[]) => {
      const plan: Plan = { units: [u], ces: [null], mc: null, npOrder: [[0]], skillUses: [] }
      return simulate(plan, quest(field), rel, opts).turns[0].nps[0].targets[0].damage
    }
    expect(dmg([777])).toBeGreaterThan(dmg([]) * 2.5) // 威力 +200%
    expect(dmg([888])).toBe(dmg([]))
  })

  it('同じ番号のスキルでも、働くクエストが違うものは別々に残す', () => {
    const skill = (id: number, quest: number) => ({ id, num: 2, name: 'x', priority: 1, condQuestId: 0, condLimitCount: 4, coolDown: [0], functions: [fn([quest])] })
    const ce = buildCe({ id: 1, name: 'ce', rarity: 5, atkBase: 0, atkMax: 0, lvMax: 1, skills: [skill(1, 100), skill(2, 200)] } as never, true)
    expect(ce.effects.filter((e) => e.kind === 'buff').map((e) => (e as BuffEffect).cond.holder[0]).sort()).toEqual([100, 200])
  })
})

describe('Buster 攻撃時の NP 獲得・フィールドの敵数', () => {
  it('Buster 宝具は当たった敵 1 体ごとに NP が入り、敵数は fieldSizes に従う', () => {
    const effs = functionToEffects(
      { funcType: 'addStateShort', funcTargetType: 'self', functvals: [], funcquestTvals: [], buffs: [{ type: 'attackAfterFunction', ckSelfIndv: [], ckOpIndv: [], script: {} }] } as never,
      { Rate: 1000, Turn: 3, Count: -1, Value: 970928 },
    )
    const u0 = unit(effs)
    const u: UnitSpec = { ...u0, np: { ...u0.np, card: 'buster' } }
    const enemies = Array.from({ length: 6 }, (_, i) => ({ name: 'e' + i, className: 'saber', attribute: 'earth', traits: [], hp: 1_000_000, tdRate: 1000 }))
    const run = (fieldSizes?: number[]) => {
      const q: QuestSpec = { name: 't', fieldTraits: [], waves: [enemies], ...(fieldSizes ? { fieldSizes } : {}) }
      const plan: Plan = { units: [u], ces: [null], mc: null, npOrder: [[0]], skillUses: [] }
      const sim = simulate(plan, q, rel, opts)
      return sim.turns[0].nps[0]
    }
    expect(run().targets.length).toBe(3)
    const six = run([6])
    expect(six.targets.length).toBe(6)
    expect(six.gaugeAfter - run().gaugeAfter).toBeGreaterThanOrEqual(3000) // 3 体ぶん（10% × 3）多い
  })
})

describe('NP 倍化', () => {
  it('溜めたゲージを 2 倍にする（先に使うと倍にならない）', () => {
    const mul: Effect = { kind: 'mulNp', target: 'self', value: 1000, rate: 1000, targetTraits: [] }
    const half: Effect = { kind: 'gainNp', target: 'self', value: 5000, rate: 1000, targetTraits: [] }
    const sk = (effects: Effect[], slot: number) => ({ owner: 'svt' as const, slot, name: 's', cooldown: 5, effects, relevant: true, needsTarget: false })
    const u = unit([half], [sk([mul], 0), sk([half], 1)])
    const run = (order: number[]) => {
      const plan: Plan = { units: [u], ces: [null], mc: null, npOrder: [[0]], skillUses: order.map((slot) => ({ turn: 1, actor: 0, slot })) }
      return simulate(plan, quest([]), rel, opts)
    }
    expect(run([1, 0]).turns[0].gaugesBefore[0]).toBe(20000) // (50% + 50%) × 2
    expect(run([0, 1]).turns[0].gaugesBefore[0]).toBe(15000) // 50% × 2 + 50%
    void mul
  })
})
