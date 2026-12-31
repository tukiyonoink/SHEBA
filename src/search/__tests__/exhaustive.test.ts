// 全件探索：制限時間・結果数の上限があっても、全部の編成を調べる。
import { describe, expect, it } from 'vitest'
import { searchParties } from '../parties'
import { bestPerCriterion, paretoFront } from '../metrics'
import type { Metrics, SearchProgress, Solution, Suggestion, SearchInput } from '../types'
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
    criteria: ['orderChange', 'time', 'skills', 'freeCe'], allowOrderChange: false,
  },
})
const run = (i: SearchInput) => {
  const sols: Solution[] = []
  const sugg: Suggestion[] = []
  const checks: string[] = []
  let last: SearchProgress | undefined
  for (const r of searchParties(i)) {
    if ('changes' in r) sugg.push(r)
    else if ('plan' in r) sols.push(r)
    else if ('checkpoint' in r) checks.push(r.checkpoint)
    else if (!('near' in r)) last = r
  }
  return { sols, sugg, last, checks }
}

describe('全件探索', () => {
  it('調べ終えた編成を渡すと、再開で飛ばす', () => {
    const noise = (k: string) => ({ ...unit(k, 0), np: { ...unit(k, 0).np, damaging: false } })
    const owned = [unit('A', 4500), unit('B', 4500), noise('N1'), noise('N2')]
    const i = base(owned, 8000, 0.9)
    const full = run({ ...i, settings: { ...i.settings, exhaustive: true } })
    expect(full.checks.length).toBeGreaterThan(0)
    expect(full.sols.length).toBeGreaterThan(0)
    const half = full.checks.slice(0, Math.ceil(full.checks.length / 2))
    const resumed = run({ ...i, settings: { ...i.settings, exhaustive: true }, resume: { done: half } })
    expect(resumed.checks.length).toBe(full.checks.length - half.length)
    expect(resumed.sols.length).toBeLessThan(full.sols.length)
    const all = run({ ...i, settings: { ...i.settings, exhaustive: true }, resume: { done: full.checks } })
    expect(all.sols).toHaveLength(0)
  })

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

  it('宝具火力 DB（フェイズ 1-2）あり・なしで、解が同じ', () => {
    const i = base(owned, hp, 0.9)
    const sig = (npDb: boolean) => {
      const r = run({ ...i, settings: { ...i.settings, exhaustive: true, npDb } })
      return { sigs: r.sols.map((s) => s.signature).sort(), cuts: r.last?.cuts }
    }
    const a = sig(false)
    const b = sig(true)
    expect(b.sigs).toEqual(a.sigs)
    expect(a.sigs.length).toBeGreaterThan(0)
    // 解が無い入力でも同じ
    const weak = [unit('A', 50), noise('N1'), noise('N2'), noise('N3')]
    const w = base(weak, 80000, 0.9)
    const r = run({ ...w, settings: { ...w.settings, exhaustive: true, npDb: true } })
    expect(r.sols).toHaveLength(0)
    expect(r.last?.done).toBe(true)
  })

  it('編成コストの上限で落とした数が出る', () => {
    const costly = owned.map((u) => ({ ...u, cost: 60 }))
    const i = base(costly, hp, 0.9)
    const { last } = run({ ...i, settings: { ...i.settings, exhaustive: true, maxCost: 118 } })
    expect(last?.cuts?.cost).toBeGreaterThan(0)
  })

  it('手番だけ違う同じ意味の解は、後ろのターンに揃えて 1 つにまとめる', () => {
    const cond = { self: [], selfAnd: false, op: [], opAnd: false, holder: [], holderNegative: false }
    const skill = (slot: number, effects: Effect[]) => ({ owner: 'svt' as const, slot, name: `S${slot + 1}`, cooldown: 9, effects, relevant: true, needsTarget: false })
    // S1：宝具威力アップ（3 ターン）。S2：NP +100%。どちらも 1 ターン目に使っても 2 ターン目に使っても同じ結果になる
    const buff: Effect = { kind: 'buff', target: 'self', buffType: 'upNpdamage', value: 1000, turn: 3, count: -1, rate: 1000, cond, targetTraits: [] }
    const charge: Effect = { kind: 'gainNp', target: 'self', value: 10000, rate: 1000, targetTraits: [] }
    const a = { ...unit('A', 4500), skills: [skill(0, [buff]), skill(1, [charge])] }
    const owned2 = [a, noise('N1'), noise('N2')]
    const q: QuestSpec = {
      name: 't', fieldTraits: [],
      waves: [
        [{ name: 'e1', className: 'saber', attribute: 'earth', traits: [], hp: 1000, tdRate: 1000 }],
        [{ name: 'e2', className: 'saber', attribute: 'earth', traits: [], hp: Number(12000), tdRate: 1000 }],
      ],
    }
    const i = { ...base(owned2, 1, 0.9), quest: q }
    const { sols } = run({ ...i, settings: { ...i.settings, exhaustive: true, timeLimitMs: 20000 } })
    const withA = sols.filter((s) => s.plan.skillUses.length > 0)
    console.log('解', sols.length, JSON.stringify(sols.map((s) => s.plan.skillUses.map((u) => `${u.turn}:${u.actor}:${u.slot}`))))
    expect(sols.length).toBeGreaterThan(0)
    // どの解も、スキルはすべて最後のターンに揃っている
    for (const s of sols) for (const u of s.plan.skillUses) expect(u.turn).toBe(s.sim.turns.length)
    // 手番だけ違う同じスキル構成は 1 つだけ
    const kinds = withA.map((s) => s.plan.skillUses.map((u) => `${u.actor}:${u.slot}`).sort().join(',') + '#' + s.plan.units.map((u) => u.key).join(','))
    expect(new Set(kinds).size).toBe(kinds.length)
  })
})

describe('パレート解と項目ごとの最良', () => {
  const m = (skills: number, seconds: number, turns = 3): { metrics: Metrics } => ({
    metrics: { orderChange: 0, skills, mcSkills: 0, npCount: 3, punches: 0, ceUsed: 0, freeCe: 3, supportCe: false, seconds, turns },
  })
  const crit = ['turns', 'skills', 'time'] as const
  const X = m(5, 60)
  const Y = m(8, 60) // X に勝たれる
  const Z = m(4, 80) // X と優劣がつかない
  it('他のどの解にも勝たれていない解だけを残す', () => {
    const f = paretoFront([X, Y, Z], [...crit])
    expect(f).toEqual([X, Z])
  })
  it('項目ごとの最良を、同じ解はまとめて返す', () => {
    const b = bestPerCriterion([X, Y, Z], [...crit])
    // ターン数は全部同じなので、評価順で上の Z。スキル数も Z、演出時間は X
    expect(b.map((x) => x.sol)).toEqual([Z, X])
    expect(b[0].criteria).toEqual(['turns', 'skills'])
    expect(b[1].criteria).toEqual(['time'])
  })
})

