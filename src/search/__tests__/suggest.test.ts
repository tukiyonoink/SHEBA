// 少しの強化の提案：倒せない編成が、1 騎の強化で倒せるとき・乱数を平均にすれば倒せるときに提案が出る。
import { describe, expect, it } from 'vitest'
import { searchParties } from '../parties'
import type { Suggestion, SearchInput } from '../types'
import type { Effect, QuestSpec, Relations, UnitSpec } from '../../engine/types'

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
    criteria: ['orderChange', 'time', 'skills', 'freeCe'], allowOrderChange: false, autoExtra: true, extraTryMaxRate: true, virtualCe: false,
  },
})
const run = (i: SearchInput) => {
  const sols: unknown[] = []
  const sugg: Suggestion[] = []
  for (const r of searchParties(i)) {
    if ('changes' in r) sugg.push(r)
    else if ('plan' in r) sols.push(r)
  }
  return { sols, sugg }
}

describe('少しの強化の提案', () => {
  const mk = (npMul: number) => [unit('A', npMul), unit('X', 0), unit('Y', 0)].map((u, i) => (i ? { ...u, np: { ...u.np, damaging: false } } : u))
  const hp = 8000 // NP 倍率 1000 あたり約 2070 ダメージ（最低乱数）

  it('倒せない編成が、宝具を強化すれば倒せるとき提案が出る', () => {
    const weak = mk(3500)
    const strong = mk(4500)
    const i = base(weak, hp, 0.9, { A: [{ label: '宝具 Lv5', unit: strong[0] }] })
    const { sols, sugg } = run(i)
    expect(sols).toHaveLength(0)
    expect(sugg.length).toBeGreaterThan(0)
    expect(sugg[0].kind).toBe('found')
    expect(sugg[0].changes[0]).toContain('宝具 Lv5')
    expect(sugg[0].solution.sim.ok).toBe(true)
  })

  it('最低乱数では倒せないが乱数 1.0 なら倒せるとき、乱数の提案が出る', () => {
    const u = mk(4000) // 最低乱数では約 8280、乱数 1.0 なら約 9200
    const { sols, sugg } = run(base(u, 8500, 0.9))
    expect(sols).toHaveLength(0)
    expect(sugg.some((s) => s.changes.some((c) => c.includes('乱数')))).toBe(true)
  })

  it('既定では、解が無くても自動の提案は出ない（惜しい編成だけ出る）', () => {
    const weak = mk(3500).map((u, k) => ({ ...u, svtId: k + 1 }))
    const strong = mk(4500)
    const i = base(weak, hp, 0.9, { A: [{ label: '宝具 Lv5', unit: strong[0] }] })
    const noAuto: SearchInput = { ...i, settings: { ...i.settings, autoExtra: false, extraTryMaxRate: false } }
    const out: unknown[] = []
    for (const r of searchParties(noAuto)) out.push(r)
    expect(out.some((r) => typeof r === 'object' && r !== null && 'changes' in r)).toBe(false)
    const near = out.find((r) => typeof r === 'object' && r !== null && 'near' in r) as { near: { progress: number; failKind?: string; sim: { ok: boolean } } } | undefined
    expect(near).toBeDefined()
    expect(near!.near.sim.ok).toBe(false)
    expect(near!.near.progress).toBeLessThan(1)
    expect(near!.near.failKind).toBeDefined()
  })

  it('追加探索だけを行うと、見つかった解より良くなる強化が出る', () => {
    const weak = mk(3500)
    const strong = mk(4500)
    const i = base(weak, hp, 0.9, { A: [{ label: '宝具 Lv5', unit: strong[0] }] })
    const extra: SearchInput = { ...i, settings: { ...i.settings, extraOnly: true, autoExtra: false } }
    const sugg: Suggestion[] = []
    for (const r of searchParties(extra)) if ('changes' in r) sugg.push(r)
    expect(sugg.length).toBeGreaterThan(0)
    expect(sugg[0].changes[0]).toContain('宝具 Lv5')
  })

  it('フォウの強化は、足りる最小の量（100 刻み）まで絞る', () => {
    const weak = mk(3500)
    const fou = { ...weak[0], atk: 12000 } // フォウ +2000 相当
    const i = base(weak, hp, 0.9, { A: [{ label: 'フォウ +2000', unit: fou }] })
    const extra: SearchInput = { ...i, settings: { ...i.settings, extraOnly: true, autoExtra: false } }
    const sugg: Suggestion[] = []
    for (const r of searchParties(extra)) if ('changes' in r) sugg.push(r)
    expect(sugg.length).toBeGreaterThan(0)
    expect(sugg[0].changes[0]).toBe('A: フォウ +1100')
    expect(sugg[0].solution.sim.ok).toBe(true)
  })
})
