// 仮想礼装：礼装なしで足りないとき、ATK だけ・NP だけの仮想礼装で解けるかを先に調べ、必要な最小の値を出す。
import { describe, expect, it } from 'vitest'
import { searchParties } from '../parties'
import type { Solution, SearchInput } from '../types'
import type { Effect, QuestSpec, Relations, UnitSpec } from '../../engine/types'

const rel: Relations = {
  classAttackRate: { saber: 1000 },
  classRelation: { saber: { saber: 1000 } },
  attributeRelation: { earth: { earth: 1000 } },
}
function unit(key: string, npMul: number, startNp: boolean): UnitSpec {
  const effects: Effect[] = [{ kind: 'damage', target: 'enemyAll', funcType: 'damageNp', multiplier: npMul, pierce: false }]
  const passives: Effect[] = startNp ? [{ kind: 'gainNp', target: 'self', value: 10000, rate: 1000, targetTraits: [] }] : []
  return {
    key, svtId: 1, name: key, className: 'saber', attribute: 'earth', traits: [], atk: 10000, cost: 0, isSupport: false,
    cards: ['arts', 'buster', 'quick'], cardHits: { arts: [100], buster: [100], quick: [100] }, cardNpGain: 100,
    np: { name: 'np', card: 'arts', hits: [100], npGain: 0, effectsByOc: Array(5).fill(effects), damaging: true, aoe: true },
    npLevel: 1, skills: [], passives, npSeconds: 10, hasCardFix: false,
  }
}
const quest = (hp: number): QuestSpec => ({ name: 't', fieldTraits: [], waves: [[{ name: 'e', className: 'saber', attribute: 'earth', traits: [], hp, tdRate: 1000 }]] })
const input = (owned: UnitSpec[], hp: number): SearchInput => ({
  quest: quest(hp), rel, owned, supports: [], ces: [], supportCes: [], mcs: [],
  settings: { allowPunch: false, allowCrit: false, overkillOnKillingHit: false, randomRate: 0.9, maxNpPerWave: 1, skillSeconds: 2, punchSeconds: 2, timeLimitMs: 4000, maxResults: 10, criteria: ['orderChange', 'time', 'skills', 'freeCe'], allowOrderChange: false, exhaustive: true },
})
const sols = (i: SearchInput) => {
  const out: Solution[] = []
  for (const r of searchParties(i)) if ('plan' in r && 'sim' in r && !('changes' in r)) out.push(r)
  return out
}

describe('仮想礼装', () => {
  const noise = (k: string) => ({ ...unit(k, 0, true), np: { ...unit(k, 0, true).np, damaging: false } })
  it('礼装なしで足りるなら、礼装は付かない', () => {
    const s = sols(input([unit('A', 4500, true), noise('X'), noise('Y')], 8000))
    expect(s.length).toBeGreaterThan(0)
    expect(s.every((x) => !x.plan.ces.some(Boolean))).toBe(true)
  })
  it('ATK が足りないときは、解ける最小の ATK の仮想礼装が出る', () => {
    // 倍率 3500 で ATK 10000 では HP 8000 に届かない（約 7245）。ATK 11042 以上が要る → 仮想礼装は ATK 1050 以上
    const s = sols(input([unit('A', 3500, true), noise('X'), noise('Y')], 8000))
    expect(s.length).toBeGreaterThan(0)
    const v = s.find((x) => x.virtualCe?.length)
    expect(v).toBeDefined()
    const ce = v!.plan.ces.find((c) => c?.virtual)!
    expect(ce.atk).toBe(1050)
    expect(v!.sim.ok).toBe(true)
  })
  it('NP が足りないときは、NP の仮想礼装が出る', () => {
    const s = sols(input([unit('A', 4500, false), noise('X'), noise('Y')], 8000))
    const v = s.find((x) => x.plan.ces.some((c) => c?.virtual))
    expect(v).toBeDefined()
    const ce = v!.plan.ces.find((c) => c?.virtual)!
    expect(['np', 'both']).toContain(ce.virtual)
  })
  it('設定で仮想礼装を切ると、礼装が無ければ解なし', () => {
    const i = input([unit('A', 3500, true), noise('X'), noise('Y')], 8000)
    expect(sols({ ...i, settings: { ...i.settings, virtualCe: false } })).toHaveLength(0)
  })
})
