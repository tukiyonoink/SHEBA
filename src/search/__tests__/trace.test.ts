// 探索木の記録（デバッグ用）：編成ごとの結果と、ビームサーチの手の木が残ること。
import { describe, expect, it } from 'vitest'
import type { Plan } from '../../engine/battleTypes'
import { searchParties } from '../parties'
import { Planner } from '../planner'
import type { SearchInput } from '../types'
import { Tracer, type TraceBatch, type TraceParty } from '../trace'
import type { Effect, QuestSpec, Relations, SkillSpec, UnitSpec } from '../../engine/types'

const rel: Relations = {
  classAttackRate: { saber: 1000 },
  classRelation: { saber: { saber: 1000 } },
  attributeRelation: { earth: { earth: 1000 } },
}
const startFull: Effect = { kind: 'gainNp', target: 'self', value: 10000, rate: 1000, targetTraits: [] }
const chargeAll: Effect = { kind: 'gainNp', target: 'ptAll', value: 10000, rate: 1000, targetTraits: [] }
const charge: SkillSpec = { owner: 'svt', slot: 0, name: 'チャージ', cooldown: 5, effects: [chargeAll], relevant: true, needsTarget: false }

function unit(key: string, o: { npMul?: number; skills?: SkillSpec[]; cost?: number } = {}): UnitSpec {
  const effects: Effect[] = o.npMul ? [{ kind: 'damage', target: 'enemyAll', funcType: 'damageNp', multiplier: o.npMul, pierce: false }] : []
  return {
    key, svtId: 1, name: key, className: 'saber', attribute: 'earth', traits: [], atk: 10000, cost: o.cost ?? 0, isSupport: false,
    cards: ['arts', 'buster', 'quick'],
    cardHits: { arts: [100], buster: [100], quick: [100] },
    cardNpGain: 100,
    np: { name: 'np', card: 'arts', hits: [100], npGain: 0, effectsByOc: Array(5).fill(effects), damaging: !!o.npMul, aoe: true },
    npLevel: 1, skills: o.skills ?? [], passives: [startFull], npSeconds: 10, hasCardFix: false,
  }
}
const enemy = { name: 'e', className: 'saber', attribute: 'earth', traits: [], hp: 8000, tdRate: 1000 }
const quest: QuestSpec = { name: 't', fieldTraits: [], waves: [[enemy], [enemy]] }

function input(owned: UnitSpec[], trace: boolean, onTrace?: (b: TraceBatch) => void, maxCost?: number): SearchInput {
  return {
    quest, rel, owned, supports: [], ces: [], supportCes: [], mcs: [], onTrace,
    settings: {
      allowPunch: false, allowCrit: false, overkillOnKillingHit: false, randomRate: 0.9,
      maxNpPerWave: 1, skillSeconds: 2, punchSeconds: 2, timeLimitMs: 4000, maxResults: 10,
      criteria: ['orderChange', 'time', 'skills', 'freeCe'], allowOrderChange: false, exhaustive: true, trace, maxCost,
    },
  }
}
function collect(i: SearchInput) {
  const parties: TraceParty[] = []
  const wrapped = { ...i, onTrace: (b: TraceBatch) => parties.push(...b.parties) }
  let sols = 0
  for (const r of searchParties(wrapped)) if ('plan' in r) sols++
  return { parties, sols }
}

describe('探索木の記録', () => {
  const owned = [unit('A', { npMul: 4500 }), unit('B', { skills: [charge] }), unit('C')]

  it('編成ごとに、通過したか・解けたかが残る', () => {
    const { parties, sols } = collect(input(owned, true))
    expect(sols).toBeGreaterThan(0)
    const solved = parties.filter((p) => p.status === 'viable' && p.solves.some((s) => s.ok))
    expect(solved.length).toBeGreaterThan(0)
    expect(solved[0].solves[0].label).toContain('A')
  })

  it('ビームサーチの手の木（出発点 → … → 成功）が残る', () => {
    const i = input(owned, true)
    const planner = new Planner(i, [], [])
    const tracer = new Tracer(() => {})
    planner.tracer = tracer
    const party = tracer.party(['A', 'B', 'C'], 'viable')
    const solve = tracer.begin(party, 'A / A')
    const base: Plan = { units: owned, ces: owned.map(() => null), mc: null, npOrder: [[0], [0]], skillUses: [] }
    const res = planner.search(base, false, 4, 8)
    tracer.end()
    expect(res.length).toBeGreaterThan(0)
    expect(solve.ok).toBe(true)
    expect(solve.nodes[0]).toMatchObject({ parent: -1, move: '出発点', success: false, progress: 0.5, fail: 'gauge' })
    const win = solve.nodes.find((n) => n.success)!
    expect(win.move).toContain('B')
    expect(win.move).toContain('チャージ')
    // 成功から親をたどると出発点に着く
    let cur = win
    while (cur.parent >= 0) cur = solve.nodes[cur.parent]
    expect(cur.id).toBe(0)
  })

  it('足切りで落とした編成も、理由つきで残る', () => {
    const costly = owned.map((u) => ({ ...u, cost: 60 }))
    const { parties } = collect(input(costly, true, undefined, 118))
    expect(parties.some((p) => p.status === 'cost')).toBe(true)
    expect(parties.every((p) => p.units.length >= 3)).toBe(true)
  })

  it('強化の提案の探し直しは記録しない（編成の記録が重ならない）', () => {
    const { parties } = collect(input(owned, true))
    const ids = parties.map((p) => p.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('trace が OFF なら、何も記録しない', () => {
    const { parties } = collect(input(owned, false))
    expect(parties).toHaveLength(0)
  })
})
