import { describe, expect, it } from 'vitest'
import { simulate } from '../simulate'
import type { Plan } from '../battleTypes'
import { withFinalWaveTurns } from '../quest'
import { searchParties } from '../../search/parties'
import type { Solution, SearchInput } from '../../search/types'
import type { BuffEffect, Effect, QuestSpec, Relations, UnitSpec } from '../types'

const rel: Relations = {
  classAttackRate: { saber: 1000 },
  classRelation: { saber: { saber: 1000 } },
  attributeRelation: { earth: { earth: 1000 } },
}
const cond = { self: [], selfAnd: false, op: [], opAnd: false, holder: [], holderNegative: false }
const regain: BuffEffect = { kind: 'buff', target: 'self', buffType: 'regainNp', value: 10000, turn: -1, count: -1, rate: 1000, cond, targetTraits: [] }
const startFull: Effect = { kind: 'gainNp', target: 'self', value: 10000, rate: 1000, targetTraits: [] }

function unit(key: string, passives: Effect[]): UnitSpec {
  const dmg: Effect[] = [{ kind: 'damage', target: 'enemyAll', funcType: 'damageNp', multiplier: 4500, pierce: false }]
  return {
    key, svtId: 1, name: key, className: 'saber', attribute: 'earth', traits: [], atk: 10000, cost: 0, isSupport: false,
    cards: ['arts', 'buster', 'quick'],
    cardHits: { arts: [100], buster: [100], quick: [100] },
    cardNpGain: 100,
    np: { name: 'np', card: 'arts', hits: [100], npGain: 0, effectsByOc: Array(5).fill(dmg), damaging: true, aoe: true },
    npLevel: 1, skills: [], passives, npSeconds: 10, hasCardFix: false,
  }
}

// 1 回の宝具が 9315（最低乱数）。HP 25000 なら 3 回で倒れる
const boss: QuestSpec = {
  name: 't',
  fieldTraits: [],
  waves: [[{ name: 'boss', className: 'saber', attribute: 'earth', traits: [], hp: 25000, tdRate: 1000 }]],
}
const opts = { allowPunch: false, allowCrit: false, overkillOnKillingHit: false }

describe('最後の Wave を複数ターンで倒す', () => {
  it('withFinalWaveTurns は続きのターンを足す', () => {
    const q = withFinalWaveTurns(boss, 4)
    expect(q.waves.length).toBe(4)
    expect(q.carry).toEqual([false, true, true, true])
    expect(withFinalWaveTurns(boss, 1)).toBe(boss)
  })

  it('敵の HP を引き継ぎ、倒した時点で終わる', () => {
    const u = unit('a', [startFull, regain])
    const q = withFinalWaveTurns(boss, 5)
    const plan: Plan = { units: [u], ces: [null], mc: null, npOrder: Array(5).fill([0]), skillUses: [] }
    const r = simulate(plan, q, rel, opts)
    expect(r.ok).toBe(true)
    expect(r.turns.length).toBe(3)
    expect(r.npCount).toBe(3)
  })

  it('ゲージが溜まっていないターンは撃たずに進み、最後のターンで倒せなければ失敗', () => {
    const u = unit('a', [startFull]) // 開始時に 100% だけ。1 回しか撃てない
    const q = withFinalWaveTurns(boss, 3)
    const plan: Plan = { units: [u], ces: [null], mc: null, npOrder: Array(3).fill([0]), skillUses: [] }
    const r = simulate(plan, q, rel, opts)
    expect(r.ok).toBe(false)
    expect(r.failKind).toBe('damage')
    expect(r.failTurn).toBe(3)
    expect(r.npCount).toBe(1)
  })

  it('探索：1 ターンでは見つからず、3 ターン以上なら 3 ターンの編成が見つかる', () => {
    const owned = [unit('a', [startFull, regain]), unit('b', []), unit('c', [])]
    const run = (turns: number): Solution[] => {
      const input: SearchInput = {
        quest: withFinalWaveTurns(boss, turns),
        rel,
        owned,
        supports: [],
        ces: [],
        supportCes: [],
        mcs: [],
        settings: {
          ...opts,
          virtualCe: false,
          allowOrderChange: false,
          maxNpPerWave: 1,
          skillSeconds: 2,
          punchSeconds: 2,
          timeLimitMs: 3000,
          maxResults: 10,
          criteria: ['turns', 'npCount'],
        },
      }
      const out: Solution[] = []
      for (const r of searchParties(input)) if ('plan' in r && 'sim' in r) out.push(r)
      return out
    }
    expect(run(1).length).toBe(0)
    expect(run(2).length).toBe(0)
    const s = run(5)
    expect(s.length).toBeGreaterThan(0)
    expect(s[0].sim.turns.length).toBe(3)
    expect(s[0].metrics.turns).toBe(3)
    expect(s[0].plan.units.map((u) => u.key)).toContain('a')
  })
})

describe('ブレイブチェイン', () => {
  const buster = unit('b', [startFull])
  buster.cards = ['buster', 'buster', 'arts', 'arts', 'quick']
  buster.cardHits = { buster: [100], arts: [100], quick: [100] }
  const hp = (n: number): QuestSpec => ({ ...boss, waves: [[{ ...boss.waves[0][0], hp: n }]] })

  it('宝具だけでは足りない HP を、通常カード 2 枚と Extra Attack で倒せる', () => {
    const plan: Plan = { units: [buster], ces: [null], mc: null, npOrder: [[0]], skillUses: [], brave: [true] }
    const only = simulate({ ...plan, brave: [false] }, hp(20000), rel, { ...opts, allowBrave: true })
    expect(only.ok).toBe(false) // 宝具 9315 のみ
    const r = simulate(plan, hp(20000), rel, { ...opts, allowBrave: true })
    expect(r.ok).toBe(true)
    const np = r.turns[0].nps[0]
    expect(np.cards?.map((c) => c.slot)).toEqual(['first', 'second', 'extra'])
    // Buster 1 枚目 → Buster 2 枚目（位置補正 1.2）→ 宝具 → Extra（1 枚目バスターの補正 +50%、Extra 2.0 倍）
    expect(np.cards?.[0].card).toBe('buster')
    expect(np.cards![1].damage).toBeGreaterThan(np.cards![0].damage)
    expect(np.oc).toBe(3) // 3 枚目で OC +200%
  })

  it('allowBrave が false なら brave の指定は無視される', () => {
    const plan: Plan = { units: [buster], ces: [null], mc: null, npOrder: [[0]], skillUses: [], brave: [true] }
    const r = simulate(plan, hp(20000), rel, opts)
    expect(r.ok).toBe(false)
  })

  it('探索：ブレイブチェインを許すと 1 ターンの編成が見つかる', () => {
    const run = (allowBrave: boolean) => {
      const input: SearchInput = {
        quest: hp(20000), rel, owned: [buster, unit('c', []), unit('d', [])], supports: [], ces: [], supportCes: [], mcs: [],
        settings: { ...opts, virtualCe: false, allowBrave, allowOrderChange: false, maxNpPerWave: 1, skillSeconds: 2, punchSeconds: 2, timeLimitMs: 3000, maxResults: 5, criteria: ['turns'] },
      }
      const out: Solution[] = []
      for (const r of searchParties(input)) if ('plan' in r && 'sim' in r) out.push(r)
      return out
    }
    expect(run(false).length).toBe(0)
    const s = run(true)
    expect(s.length).toBeGreaterThan(0)
    expect(s[0].plan.brave?.[0]).toBe(true)
  })
})
