// 全件探索：制限時間・結果数の上限があっても、全部の編成を調べる。
import { describe, expect, it } from 'vitest'
import { searchParties } from '../search'
import type { SearchInput, SearchProgress, Solution, Suggestion } from '../search'
import type { Effect, QuestSpec, Relations, UnitSpec } from '../types'

const rel: Relations = {
  classAttackRate: { saber: 1000 },
  classRelation: { saber: { saber: 1000 } },
  attributeRelation: { earth: { earth: 1000 } },
}
const startFull: Effect = { kind: 'gainNp', target: 'self', value: 10000, rate: 1000, targetTraits: [] }

function unit(key: string, npMul: number): UnitSpec {
  const effects: Effect[] = [{ kind: 'damage', target: 'enemyAll', funcType: 'damageNp', multiplier: npMul, pierce: false }]
  return {
    key, svtId: 1, name: key, className: 'saber', attribute: 'earth', traits: [], atk: 10000, cost: 0, isSupport: false,
    cards: ['arts', 'buster', 'quick'],
    cardHits: { arts: [100], buster: [100], quick: [100] },
    cardNpGain: 100,
    np: { name: 'np', card: 'arts', hits: [100], npGain: 0, effectsByOc: Array(5).fill(effects), damaging: true, aoe: true },
    npLevel: 1, skills: [], passives: [startFull], npSeconds: 10, hasCardFix: false,
  }
}
const quest = (hp: number): QuestSpec => ({
  name: 't',
  fieldTraits: [],
  waves: [[{ name: 'e', className: 'saber', attribute: 'earth', traits: [], hp, tdRate: 1000 }]],
})
const base = (owned: UnitSpec[], hp: number, rate: number, upgrades?: SearchInput['upgrades']): SearchInput => ({
  quest: quest(hp), rel, owned, supports: [], ces: [], supportCes: [], mcs: [], upgrades,
  settings: {
    allowPunch: false, allowCrit: false, overkillOnKillingHit: false, randomRate: rate,
    maxNpPerWave: 1, skillSeconds: 2, punchSeconds: 2, timeLimitMs: 4000, maxResults: 10,
    criteria: ['orderChange', 'time', 'skills', 'freeCe'], allowOrderChange: false,
  },
})
const run = (i: SearchInput) => {
  const sols: Solution[] = []
  const sugg: Suggestion[] = []
  let last: SearchProgress | undefined
  for (const r of searchParties(i)) {
    if ('changes' in r) sugg.push(r)
    else if ('plan' in r) sols.push(r)
    else last = r
  }
  return { sols, sugg, last }
}

describe('全件探索', () => {
  const noise = (k: string) => ({ ...unit(k, 0), np: { ...unit(k, 0).np, damaging: false } })
  const owned = [unit('A', 4500), unit('B', 4500), noise('N1'), noise('N2'), noise('N3')]
  const hp = 8000

  it('結果数の上限があっても、条件に合う編成を全部出す', () => {
    const quick = run({ ...base(owned, hp, 0.9), settings: { ...base(owned, hp, 0.9).settings, maxResults: 1 } })
    const full = run({ ...base(owned, hp, 0.9), settings: { ...base(owned, hp, 0.9).settings, maxResults: 1, exhaustive: true } })
    expect(quick.sols.length).toBeGreaterThan(0)
    expect(full.sols.length).toBeGreaterThan(quick.sols.length)
    // A を含む編成と B を含む編成が両方ある
    const withUnit = (k: string) => full.sols.some((s) => s.plan.units.some((u) => u.key === k))
    expect(withUnit('A') && withUnit('B')).toBe(true)
    expect(full.last?.done).toBe(true)
  })

  it('倒せる騎がいないときは、解が無いまま終わる', () => {
    const weak = [unit('A', 50), noise('N1'), noise('N2'), noise('N3')]
    const { sols, last } = run({ ...base(weak, 80000, 0.9), settings: { ...base(weak, 80000, 0.9).settings, exhaustive: true } })
    expect(sols).toHaveLength(0)
    expect(last?.done).toBe(true)
    expect(last?.cuts).toBeDefined()
  })

  it('編成コストの上限で落とした数が出る', () => {
    const costly = owned.map((u) => ({ ...u, cost: 60 }))
    const i = base(costly, hp, 0.9)
    const { last } = run({ ...i, settings: { ...i.settings, exhaustive: true, maxCost: 118 } })
    expect(last?.cuts?.cost).toBeGreaterThan(0)
  })
})
