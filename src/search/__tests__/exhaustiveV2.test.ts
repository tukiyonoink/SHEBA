// 全件探索 v2（exhaustiveV2.ts）：使う騎の選定・編成の列挙・足切り・並列の分担と再開
import { describe, expect, it } from 'vitest'
import { searchPartiesV2, selectUnits, enumerateParties, orderings, countParties, strongestEnemy } from '../exhaustiveV2'
import type { SearchProgress, Solution, SearchInput } from '../types'
import type { Effect, QuestSpec, Relations, UnitSpec } from '../../engine/types'

const rel: Relations = {
  classAttackRate: { saber: 1000 },
  classRelation: { saber: { saber: 1000 } },
  attributeRelation: { earth: { earth: 1000 } },
}
const startFull: Effect = { kind: 'gainNp', target: 'self', value: 10000, rate: 1000, targetTraits: [] }

function unit(key: string, npMul: number, extra: Partial<UnitSpec> = {}): UnitSpec {
  const effects: Effect[] = [{ kind: 'damage', target: 'enemyAll', funcType: 'damageNp', multiplier: npMul, pierce: false }]
  return {
    key, svtId: [...key].reduce((n, c) => n * 131 + c.charCodeAt(0), 7), name: key, className: 'saber', attribute: 'earth', traits: [], atk: 10000, cost: 0, isSupport: false,
    cards: ['arts', 'buster', 'quick'],
    cardHits: { arts: [100], buster: [100], quick: [100] },
    cardNpGain: 100,
    np: { name: 'np', card: 'arts', hits: [100], npGain: 0, effectsByOc: Array(5).fill(effects), damaging: true, aoe: true },
    npLevel: 1, skills: [], passives: [startFull], npSeconds: 10, hasCardFix: false,
    ...extra,
  }
}
const noise = (k: string) => ({ ...unit(k, 0), np: { ...unit(k, 0).np, damaging: false } })
const quest = (hp: number): QuestSpec => ({
  name: 't',
  fieldTraits: [],
  waves: [[{ name: 'e', className: 'saber', attribute: 'earth', traits: [], hp, tdRate: 1000 }]],
})
const base = (owned: UnitSpec[], hp: number, supports: UnitSpec[] = []): SearchInput => ({
  quest: quest(hp), rel, owned, supports, ces: [], supportCes: [], mcs: [],
  settings: {
    allowPunch: false, allowCrit: false, overkillOnKillingHit: false, randomRate: 0.9,
    maxNpPerWave: 1, skillSeconds: 2, punchSeconds: 2, timeLimitMs: 4000, maxResults: 10,
    criteria: ['orderChange', 'time', 'skills', 'freeCe'], allowOrderChange: false,
    exhaustive: true, exhaustiveV2: true,
  },
})
const run = (i: SearchInput) => {
  const sols: Solution[] = []
  const checks: string[] = []
  let last: SearchProgress | undefined
  for (const r of searchPartiesV2(i)) {
    if ('changes' in r || 'near' in r || 'stepInfo' in r) continue
    if ('plan' in r) sols.push(r)
    else if ('checkpoint' in r) checks.push(r.checkpoint)
    else last = r
  }
  return { sols, checks, last }
}

describe('全件探索 v2：3 章 使用サーヴァントの選定', () => {
  it('敵は HP が最も高い 1 体（同じ HP なら後のウェーブ）', () => {
    const q: QuestSpec = {
      name: 'q', fieldTraits: [],
      waves: [[{ name: 'a', className: 'saber', attribute: 'earth', traits: [], hp: 500, tdRate: 1000 }], [{ name: 'b', className: 'saber', attribute: 'earth', traits: [], hp: 500, tdRate: 1000 }]],
    }
    expect(strongestEnemy(q)?.name).toBe('b')
  })

  it('宝具威力の上位だけを使い、補助宝具を持つ騎とサポートは順位によらず使う', () => {
    const owned = [unit('A', 1000), unit('B', 4000), unit('C', 3000), unit('D', 2000), noise('H')]
    const sup = unit('S', 100, { isSupport: true })
    const i = base(owned, 10000, [sup])
    const sel = selectUnits({ ...i, settings: { ...i.settings, v2NpTop: 2 } })
    expect(sel.npRank.map((r) => r.unit.key)).toEqual(['B', 'C', 'D', 'A'])
    expect(sel.owned.map((u) => u.key)).toEqual(['B', 'C', 'H'])
    expect(sel.excluded.map((u) => u.key).sort()).toEqual(['A', 'D'])
    expect(sel.supports.map((u) => u.key)).toEqual(['S'])
    // 0 = 全員
    expect(selectUnits({ ...i, settings: { ...i.settings, v2NpTop: 0 } }).owned).toHaveLength(5)
  })
})

describe('全件探索 v2：5 章 編成の列挙', () => {
  const owned = ['A', 'B', 'C', 'D', 'E'].map((k) => unit(k, 1000))
  it('控えが出る手段が無いときは 3 人だけ。同じ組は 1 件', () => {
    const all = [...enumerateParties(owned, [], 6, false)]
    expect(all).toHaveLength(10)
    expect(new Set(all.map((p) => p.map((u) => u.key).sort().join(''))).size).toBe(10)
  })
  it('退場役かオダチェンで控えを出せるときだけ 4 人以上を作る', () => {
    const leaver = unit('L', 1000, { np: { ...unit('L', 1000).np, effectsByOc: Array(5).fill([{ kind: 'leave', target: 'self', mode: 'death', timing: 'immediate', turns: 0, targetTraits: [] }]) } })
    const withLeaver = [...owned, leaver]
    const parties = [...enumerateParties(withLeaver, [], 6, false)]
    // 4 人は退場役を含む組だけ（控え 1 人 = 退場 1 回）、5 人以上は無い
    expect(parties.filter((p) => p.length === 4).every((p) => p.includes(leaver))).toBe(true)
    expect(parties.filter((p) => p.length === 4)).toHaveLength(10)
    expect(parties.some((p) => p.length >= 5)).toBe(false)
    // オダチェンがあれば、退場役 1 + オダチェン 1 で控え 2 人まで
    expect([...enumerateParties(withLeaver, [], 6, true)].some((p) => p.length === 5)).toBe(true)
  })
  it('サポートは 1 枠まで、数の見込みと一致する', () => {
    const sups = [unit('S', 1000, { isSupport: true }), unit('T', 1000, { isSupport: true })]
    const all = [...enumerateParties(owned, sups, 3, false)]
    expect(all.every((p) => p.filter((u) => u.isSupport).length <= 1)).toBe(true)
    expect(all).toHaveLength(countParties(5, 2, 3))
  })
})

describe('全件探索 v2：7 章 前衛と控えの並び', () => {
  it('陳宮がいないときは前衛の順番を区別せず、控えの順番だけ区別する', () => {
    const p = ['A', 'B', 'C', 'D', 'E'].map((k) => unit(k, 1000))
    const all = [...orderings(p)]
    // 前衛 C(5,3)=10 通り × 控え 2! = 20
    expect(all).toHaveLength(20)
  })
  it('陳宮がいるときは前衛の順番も区別する', () => {
    const chen = unit('Z', 1000, { np: { ...unit('Z', 1000).np, effectsByOc: Array(5).fill([{ kind: 'leave', target: 'ptFirstOther', mode: 'death', timing: 'immediate', turns: 0, targetTraits: [] }]) } })
    expect([...orderings([chen, unit('A', 1), unit('B', 1)])]).toHaveLength(6)
  })
})

describe('全件探索 v2：探索', () => {
  const owned = [unit('A', 4500), unit('B', 4500), noise('N1'), noise('N2')]

  it('倒せる騎を含む編成の解を全部出し、最後に done になる', () => {
    const { sols, last } = run(base(owned, 8000))
    expect(sols.length).toBeGreaterThan(0)
    expect(last?.done).toBe(true)
    const withUnit = (k: string) => sols.some((s) => s.plan.units.some((u) => u.key === k))
    expect(withUnit('A') && withUnit('B')).toBe(true)
  })

  it('倒せる騎がいないときは解が無く、足切りの理由が数えられる', () => {
    const weak = [unit('A', 50), noise('N1'), noise('N2'), noise('N3')]
    const { sols, last } = run(base(weak, 80000))
    expect(sols).toHaveLength(0)
    expect(last?.done).toBe(true)
    const c = last!.cuts!
    expect(c.attacker + c.damage + c.supply + c.assign).toBeGreaterThan(0)
  })

  it('コストの上限で落とした数が出る（足切りの最初の理由）', () => {
    const costly = owned.map((u) => ({ ...u, cost: 60 }))
    const i = base(costly, 8000)
    const { last } = run({ ...i, settings: { ...i.settings, maxCost: 118 } })
    expect(last?.cuts?.cost).toBeGreaterThan(0)
  })

  it('順位から外れた騎を使う解は出ない', () => {
    const i = base([unit('A', 4500), unit('B', 4500), unit('C', 4500), noise('N1'), noise('N2')], 8000)
    const { sols } = run({ ...i, settings: { ...i.settings, v2NpTop: 1 } })
    expect(sols.length).toBeGreaterThan(0)
    expect(sols.every((s) => !s.plan.units.some((u) => u.key === 'B' || u.key === 'C'))).toBe(true)
  })

  it('途中で止めて再開した結果と、止めずに最後まで動かした結果が同じになる', () => {
    const i = base(owned, 8000)
    const full = run(i)
    expect(full.checks.length).toBeGreaterThan(1)
    const half = full.checks.slice(0, Math.ceil(full.checks.length / 2))
    const rest = run({ ...i, resume: { done: half } })
    expect(rest.checks).toEqual(full.checks.filter((c) => !half.includes(c)))
    const resumedSigs = new Set([...run({ ...i, resume: { done: full.checks.filter((c) => !rest.checks.includes(c)) } }).sols.map((s) => s.signature)])
    const restSigs = new Set(rest.sols.map((s) => s.signature))
    // 再開で出た解は、通しの解の一部
    const fullSigs = new Set(full.sols.map((s) => s.signature))
    for (const s of restSigs) expect(fullSigs.has(s)).toBe(true)
    expect(resumedSigs.size).toBe(restSigs.size)
    // 全部済みなら何も出ない
    expect(run({ ...i, resume: { done: full.checks } }).sols).toHaveLength(0)
  })

  it('並列の分担（番号の剰余）を合わせると、通しの解の集合と同じになる', () => {
    const i = base(owned, 8000)
    const full = new Set(run(i).sols.map((s) => s.signature))
    for (const count of [2, 3]) {
      const merged = new Set<string>()
      for (let index = 0; index < count; index++) for (const s of run({ ...i, shard: { index, count } }).sols) merged.add(s.signature)
      expect(merged).toEqual(full)
    }
  })
})
