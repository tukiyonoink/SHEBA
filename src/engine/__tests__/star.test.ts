// スターロジック：発生率の式と、クリティカルがスター 50 個以上のターンだけになること。
import { describe, expect, it } from 'vitest'
import { simulate } from '../simulate'
import type { Plan } from '../battleTypes'
import { starDropRate, starsFromRates } from '../formula'
import type { Effect, QuestSpec, Relations, UnitSpec } from '../types'

const rel: Relations = {
  classAttackRate: { saber: 1000 },
  classRelation: { saber: { saber: 1000 } },
  attributeRelation: { earth: { earth: 1000 } },
}

describe('スター発生率', () => {
  const base = { starGen: 100, card: 'quick' as const, position: 0, buff: 0, enemyMod: 0, critical: false, overkill: false }
  it('カードの色・位置・クリティカル・オーバーキルで増える', () => {
    expect(starDropRate(base)).toBe(900) // 10% + Quick 80%
    expect(starDropRate({ ...base, card: 'arts' })).toBe(100)
    expect(starDropRate({ ...base, card: 'buster' })).toBe(200)
    expect(starDropRate({ ...base, position: 2 })).toBe(100 + 960)
    expect(starDropRate({ ...base, critical: true, overkill: true })).toBe(900 + 200 + 300)
    expect(starDropRate({ ...base, buff: 500, enemyMod: -2000 })).toBe(0)
  })
  it('hit ごとの発生率の合計の整数部が、確実に出る数', () => {
    expect(starsFromRates([900, 900])).toBe(1)
    expect(starsFromRates([500, 400])).toBe(0)
  })
})

describe('クリティカルとスター', () => {
  const unit = (stars: number): UnitSpec => {
    const passives: Effect[] = stars ? [{ kind: 'gainStar', target: 'self', value: stars }] : []
    return {
      key: 'A', svtId: 1, name: 'A', className: 'saber', attribute: 'earth', traits: [], atk: 10000, cost: 0, isSupport: false,
      cards: ['quick', 'quick', 'quick'],
      cardHits: { arts: [100], buster: [100], quick: [100] },
      cardNpGain: 100,
      np: { name: 'np', card: 'arts', hits: [100], npGain: 0, effectsByOc: Array(5).fill([{ kind: 'damage', target: 'enemyAll', funcType: 'damageNp', multiplier: 1, pierce: false }]), damaging: true, aoe: true },
      npLevel: 1, skills: [], passives, npSeconds: 10, hasCardFix: false,
    }
  }
  const quest: QuestSpec = { name: 't', fieldTraits: [], waves: [[{ name: 'e', className: 'saber', attribute: 'earth', traits: [], hp: 1500, tdRate: 1000 }]] }
  const run = (stars: number, allowStar: boolean) => {
    const u = unit(stars)
    const plan: Plan = { units: [u, { ...u, key: 'B' }, { ...u, key: 'C' }], ces: [null, null, null], mc: null, npOrder: [[]], skillUses: [] }
    plan.units[0].passives.push({ kind: 'gainNp', target: 'self', value: 10000, rate: 1000, targetTraits: [] })
    const res = simulate(plan, quest, rel, { allowPunch: true, allowCrit: true, allowStar, overkillOnKillingHit: false })
    return res.turns[0].punches.map((p) => p.crit)
  }
  it('スターを計算しないときは、スター 50 以上を前提にクリティカルで殴る', () => {
    expect(run(0, false).every(Boolean)).toBe(true)
  })
  it('スターを計算すると、スターが無いターンはクリティカルにならない', () => {
    const c = run(0, true)
    expect(c.length).toBeGreaterThan(0)
    expect(c.some(Boolean)).toBe(false)
  })
  it('スキル・パッシブでスターが 50 個あればクリティカルになる', () => {
    expect(run(50, true).every(Boolean)).toBe(true)
  })
})
