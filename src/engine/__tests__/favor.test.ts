// マスター好感度（スペース・エレシュキガル）：ゲージのレベル換算（10 ごとに +1、端数は切り捨て）と宝具威力の確認。
import { describe, expect, it } from 'vitest'
import { simulate } from '../simulate'
import type { Plan, SkillUse } from '../battleTypes'
import type { BuffEffect, Effect, QuestSpec, Relations, SkillSpec, UnitSpec } from '../types'

const rel: Relations = { classAttackRate: { saber: 1000 }, classRelation: { saber: { saber: 1000 } }, attributeRelation: { earth: { earth: 1000 } } }
const opts = { allowPunch: false, allowCrit: false, overkillOnKillingHit: false, randomRate: 1 }
const startFull: Effect = { kind: 'gainNp', target: 'self', value: 10000, rate: 1000, targetTraits: [] }
const plain = (name: string, effects: Effect[] = [], cooldown = 5): SkillSpec => ({ owner: 'svt', slot: 0, name, cooldown, effects, relevant: true, needsTarget: false })

/** NP 倍率 1000 × (1000 + 100 × レベル)/1000 の騎。skills 3 つ（効果なし） */
function eresh(o: { bond?: number; support?: boolean; flat?: boolean } = {}): UnitSpec {
  const dmg: Effect = { kind: 'damage', target: 'enemyAll', funcType: 'damageNpBattlePointPhase', multiplier: 1000, pierce: false, ...(o.flat ? {} : { bpPhase: { base: 1000, per: 100 } }) }
  return {
    key: 'E', svtId: 3300200, name: 'E', className: 'saber', attribute: 'earth', traits: [], atk: 10000, cost: 0,
    isSupport: !!o.support, cards: ['arts', 'buster', 'quick'], cardHits: { arts: [100], buster: [100], quick: [100] }, cardNpGain: 100,
    np: { name: 'np', card: 'arts', hits: [100], npGain: 0, effectsByOc: Array(5).fill([dmg]), damaging: true, aoe: true },
    npLevel: 1, skills: [plain('a'), plain('b'), plain('c')], passives: [startFull], npSeconds: 10, hasCardFix: false,
    ...(o.flat ? {} : { bp: { bond: o.bond ?? 0 } }),
  }
}
const filler = (): UnitSpec => ({ ...eresh({ flat: true }), key: 'F', svtId: 1, np: { ...eresh().np, damaging: false, effectsByOc: Array(5).fill([]) }, passives: [], skills: [plain('x', [{ kind: 'buff', target: 'ptAll', buffType: 'upCommandarts', value: 0, turn: 1, count: -1, rate: 1000, cond: { self: [], selfAnd: false, op: [], opAnd: false, holder: [], holderNegative: false }, targetTraits: [] } as BuffEffect])] })
const quest: QuestSpec = { name: 't', fieldTraits: [], waves: [[{ name: 'e', className: 'saber', attribute: 'earth', traits: [], hp: 99999999, tdRate: 1000 }]] }

function dmg(u: UnitSpec, uses: SkillUse[] = []): number {
  const units = [u, filler(), filler()]
  const plan: Plan = { units, ces: units.map(() => null), mc: null, npOrder: [[0]], skillUses: uses }
  const r = simulate(plan, quest, rel, opts)
  return r.turns[0].nps[0].targets[0].damage
}
const flat = dmg(eresh({ flat: true })) // 倍率 1.0（好感度なし）の基準
const lv = (d: number) => Math.round((d / flat) * 10 - 10) // 1 + 0.1 × レベル → レベル

describe('マスター好感度', () => {
  it('絆 0・前衛スタート：開始 5 → 宝具のカード +3 で 8 → Lv1（1.1 倍）', () => {
    expect(lv(dmg(eresh({ bond: 0 })))).toBe(1)
  })
  it('絆 5：開始 10 → +3 で 13 → Lv2。端数（13 の 3）は切り捨て', () => {
    expect(lv(dmg(eresh({ bond: 5 })))).toBe(2)
  })
  it('絆 5 でスキル 1 つ：10 + 5 + 3 = 18 → Lv2、スキル 2 つ：+3 で 21 → Lv3', () => {
    expect(lv(dmg(eresh({ bond: 5 }), [{ turn: 1, actor: 0, slot: 0 }]))).toBe(2)
    expect(lv(dmg(eresh({ bond: 5 }), [{ turn: 1, actor: 0, slot: 0 }, { turn: 1, actor: 0, slot: 1 }]))).toBe(3)
  })
  it('スキル 3 つ全部：10 + 5 + 3 + 3 + 3 = 24 → Lv3（Lv は 1 + floor(ゲージ/10)）', () => {
    expect(lv(dmg(eresh({ bond: 5 }), [0, 1, 2].map((s) => ({ turn: 1, actor: 0, slot: s }))))).toBe(3)
  })
  it('サポートはゲージが増えず Lv0（1.0 倍）', () => {
    expect(lv(dmg(eresh({ bond: 5, support: true })))).toBe(0)
  })
})
