// 宝具を撃たない wave を、通常カード 3 枚＋Extra Attack で倒す（allowCardWave）。
import { describe, expect, it } from 'vitest'
import { searchParties } from '../../search/parties'
import type { Solution, SearchInput } from '../../search/types'
import type { Effect, QuestSpec, Relations, UnitSpec } from '../types'

const rel: Relations = {
  classAttackRate: { saber: 1000 },
  classRelation: { saber: { saber: 1000 } },
  attributeRelation: { earth: { earth: 1000 } },
}
const startFull: Effect = { kind: 'gainNp', target: 'self', value: 10000, rate: 1000, targetTraits: [] }

function unit(key: string): UnitSpec {
  const effects: Effect[] = [{ kind: 'damage', target: 'enemyAll', funcType: 'damageNp', multiplier: 4500, pierce: false }]
  return {
    key, svtId: 1, name: key, className: 'saber', attribute: 'earth', traits: [], atk: 10000, cost: 0, isSupport: false,
    cards: ['arts', 'buster', 'quick'],
    cardHits: { arts: [100], buster: [100], quick: [100] },
    cardNpGain: 100,
    np: { name: 'np', card: 'arts', hits: [100], npGain: 0, effectsByOc: Array(5).fill(effects), damaging: true, aoe: true },
    npLevel: 1, skills: [], passives: [startFull], npSeconds: 10, hasCardFix: false,
  }
}
const enemy = (hp: number) => ({ name: 'e', className: 'saber', attribute: 'earth', traits: [], hp, tdRate: 1000 })
// 1 wave 目は宝具で倒す。宝具のゲージは開始時の 100% だけなので、2 wave 目は宝具を撃てない（通常カードで倒すしかない）
const noise = (k: string): UnitSpec => ({ ...unit(k), np: { ...unit(k).np, damaging: false }, passives: [] })
const quest: QuestSpec = { name: 't', fieldTraits: [], waves: [[enemy(8000)], [enemy(3000)]] }
const input = (allowCardWave: boolean): SearchInput => ({
  quest, rel, owned: [unit('A'), noise('N1'), noise('N2')], supports: [], ces: [], supportCes: [], mcs: [],
  settings: {
    allowPunch: false, allowCrit: false, overkillOnKillingHit: false, randomRate: 0.9, allowCardWave,
    maxNpPerWave: 1, skillSeconds: 2, punchSeconds: 2, timeLimitMs: 4000, maxResults: 10,
    criteria: ['orderChange', 'time', 'skills', 'freeCe'], allowOrderChange: false,
  },
})
const run = (i: SearchInput) => {
  const sols: Solution[] = []
  for (const r of searchParties(i)) if ('plan' in r && 'sim' in r) sols.push(r)
  return sols
}

describe('宝具を撃たない wave（通常カード 3 枚）', () => {
  it('設定がオフなら、宝具が 1 回しか撃てない編成は解けない', () => {
    expect(run(input(false))).toHaveLength(0)
  })
  it('設定がオンなら、2 wave 目を通常カードで倒す解が出る', () => {
    const sols = run(input(true))
    expect(sols.length).toBeGreaterThan(0)
    // 宝具を撃てない wave がある解は、その wave を通常カード 3 枚＋Extra Attack で倒している
    const s = sols.find((x) => x.sim.turns.some((t) => t.cardTurn))!
    expect(s).toBeDefined()
    expect(s.sim.ok).toBe(true)
    const w = s.sim.turns.findIndex((t) => t.cardTurn)
    expect(s.sim.turns[w].nps).toHaveLength(0)
    expect(s.sim.turns[w].cardTurn!.cards.length).toBeGreaterThan(0) // 通常カード（敵が残っていれば Extra Attack まで）
    expect(s.plan.cards?.[w]).toBeDefined()
  })
})
