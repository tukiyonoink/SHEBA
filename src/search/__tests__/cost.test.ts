// 編成コストの上限の確認。
import { describe, expect, it } from 'vitest'
import { searchParties } from '../parties'
import { planCost } from '../plan'
import type { Solution, SearchInput } from '../types'
import type { BuffEffect, CeSpec, Effect, QuestSpec, Relations, UnitSpec } from '../../engine/types'

const rel: Relations = {
  classAttackRate: { saber: 1000 },
  classRelation: { saber: { saber: 1000 } },
  attributeRelation: { earth: { earth: 1000 } },
}
const cond = { self: [], selfAnd: false, op: [], opAnd: false, holder: [], holderNegative: false }
const startFull: Effect = { kind: 'gainNp', target: 'self', value: 10000, rate: 1000, targetTraits: [] }
const atkUp = (value: number): BuffEffect => ({
  kind: 'buff',
  target: 'self',
  buffType: 'upAtk',
  value,
  turn: -1,
  count: -1,
  rate: 1000,
  cond,
  targetTraits: [],
})

function unit(key: string, cost: number, o: { npMul?: number; support?: boolean } = {}): UnitSpec {
  const effects: Effect[] = o.npMul
    ? [{ kind: 'damage', target: 'enemyAll', funcType: 'damageNp', multiplier: o.npMul, pierce: false }]
    : []
  return {
    key,
    svtId: 1,
    name: key,
    className: 'saber',
    attribute: 'earth',
    traits: [],
    atk: 10000,
    cost,
    isSupport: !!o.support,
    cards: ['arts', 'buster', 'quick'],
    cardHits: { arts: [100], buster: [100], quick: [100] },
    cardNpGain: 100,
    np: { name: 'np', card: 'arts', hits: [100], npGain: 0, effectsByOc: Array(5).fill(effects), damaging: !!o.npMul, aoe: true },
    npLevel: 1,
    skills: [],
    passives: [startFull],
    npSeconds: 10,
    hasCardFix: false,
  }
}

// ATK+50% の礼装（コスト 12）
const ce: CeSpec = { key: 'ce:1', equipId: 1, name: 'ATK礼装', atk: 0, cost: 12, mlb: true, effects: [atkUp(500)], relevant: true }

const quest = (hp: number): QuestSpec => ({
  name: 't',
  fieldTraits: [],
  waves: [[{ name: 'e', className: 'saber', attribute: 'earth', traits: [], hp, tdRate: 1000 }]],
})

// A の宝具だけでは 13000 に届かず、ATK+50% の礼装を付ければ倒せる
function input(maxCost: number, o: { supportA?: boolean } = {}): SearchInput {
  const A = unit('A', 16, { npMul: 4500, support: o.supportA })
  return {
    quest: quest(13000),
    rel,
    owned: o.supportA ? [unit('B', 3), unit('C', 3)] : [A, unit('B', 3), unit('C', 3)],
    supports: o.supportA ? [A] : [],
    ces: [{ spec: ce, count: 1 }],
    supportCes: o.supportA ? [ce] : [],
    mcs: [],
    settings: {
      allowPunch: false,
      allowCrit: false,
      overkillOnKillingHit: false,
      maxNpPerWave: 1,
      skillSeconds: 2,
      punchSeconds: 2,
      timeLimitMs: 20000,
      maxResults: 20,
      criteria: ['orderChange', 'time', 'skills', 'freeCe'],
      allowOrderChange: false,
      maxCost,
    },
  }
}

const run = (i: SearchInput) => {
  const sols: Solution[] = []
  for (const r of searchParties(i)) if ('plan' in r) sols.push(r)
  return sols
}

describe('編成コスト', () => {
  it('礼装を付けるとコスト上限を超えるなら見つからない', () => {
    // A16 + B3 + C3 + 礼装12 = 34
    expect(run(input(33))).toHaveLength(0)
    const sols = run(input(34))
    expect(sols.length).toBeGreaterThan(0)
    expect(planCost(sols[0].plan)).toBe(34)
  })

  it('0 は制限なし', () => {
    expect(run(input(0)).length).toBeGreaterThan(0)
  })

  it('サーヴァントだけで上限を超える編成は探さない', () => {
    expect(run(input(21))).toHaveLength(0)
  })

  it('サポートとその礼装はコストに数えない', () => {
    // 自分の B3 + C3 = 6 だけが数えられる
    const sols = run(input(6, { supportA: true }))
    expect(sols.length).toBeGreaterThan(0)
    expect(planCost(sols[0].plan)).toBe(6)
  })
})
