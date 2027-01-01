// 敵への即死：設定 ON のときだけ、確殺（成功率 100% 以上）なら倒す。
import { describe, expect, it } from 'vitest'
import { rankNp } from '../../calc/npRanking'
import { runQuestCalc } from '../../calc/questCalc'
import { simulate } from '../simulate'
import type { Plan } from '../battleTypes'
import type { Effect, QuestSpec, Relations, SkillSpec, UnitSpec } from '../types'
import { functionToEffects } from '../parse/effects'
import type { NiceFunction } from '../../data/atlasTypes'

const rel: Relations = {
  classAttackRate: { saber: 1000 },
  classRelation: { saber: { saber: 1000 } },
  attributeRelation: { earth: { earth: 1000 } },
}
const base = { allowPunch: false, allowCrit: false, overkillOnKillingHit: false }
const kill = (rate: number, force = false, target: 'enemy' | 'enemyAll' = 'enemyAll'): Effect => ({ kind: 'kill', target, rate, force, targetTraits: [] })
const skill = (effects: Effect[]): SkillSpec => ({ owner: 'svt', slot: 0, name: 's', cooldown: 5, effects, relevant: true, needsTarget: false })
function unit(skills: SkillSpec[], npEffects: Effect[] = []): UnitSpec {
  return {
    key: 'u', svtId: 1, name: 'u', className: 'saber', attribute: 'earth', traits: [], atk: 1000, isSupport: false,
    cards: ['arts', 'buster', 'quick'], cardHits: { arts: [100], buster: [100], quick: [100] }, cardNpGain: 100,
    np: { name: 'np', card: 'arts', hits: [100], npGain: 0, effectsByOc: Array(5).fill(npEffects), damaging: false, aoe: true },
    npLevel: 1, skills, passives: [{ kind: 'gainNp', target: 'self', value: 10000, rate: 1000, targetTraits: [] }], npSeconds: 10, hasCardFix: false,
  }
}
const quest = (deathRate: number | undefined): QuestSpec => ({
  name: 't', fieldTraits: [],
  waves: [[1, 2].map(() => ({ name: 'e', className: 'saber', attribute: 'earth', traits: [], hp: 1_000_000, tdRate: 1000, ...(deathRate === undefined ? {} : { deathRate }) }))],
})
const run = (u: UnitSpec, q: QuestSpec, allow: boolean) => {
  const plan: Plan = { units: [u], ces: [null], mc: null, npOrder: [[]], skillUses: u.skills.length ? [{ turn: 1, actor: 0, slot: 0 }] : [] }
  return simulate(plan, q, rel, { ...base, allowInstantDeath: allow })
}

describe('敵への即死', () => {
  it('設定 OFF なら効かない', () => {
    expect(run(unit([skill([kill(1000)])]), quest(1000), false).ok).toBe(false)
  })
  it('確殺（成功率 × 即死率が 100%）なら倒せる', () => {
    expect(run(unit([skill([kill(1000)])]), quest(1000), true).ok).toBe(true)
  })
  it('即死率が低い・不明なら確殺にならず効かない', () => {
    expect(run(unit([skill([kill(1000)])]), quest(500), true).ok).toBe(false)
    expect(run(unit([skill([kill(1000)])]), quest(undefined), true).ok).toBe(false)
  })
  it('成功率が足りなければ効かない。強制即死は敵の即死率を無視する', () => {
    expect(run(unit([skill([kill(800)])]), quest(1000), true).ok).toBe(false)
    expect(run(unit([skill([kill(1000, true)])]), quest(0), true).ok).toBe(true)
  })
  it('単体の即死は 1 体だけ倒す', () => {
    expect(run(unit([skill([kill(1000, false, 'enemy')])]), quest(1000), true).ok).toBe(false)
  })
  it('宝具の即死も倒せる', () => {
    const plan: Plan = { units: [unit([], [kill(1000)])], ces: [null], mc: null, npOrder: [[0]], skillUses: [] }
    expect(simulate(plan, quest(1000), rel, { ...base, allowInstantDeath: true }).ok).toBe(true)
  })
  it('Atlas の instantDeath を敵対象の kill に変換する', () => {
    const f = { funcType: 'instantDeath', funcTargetType: 'enemyAll', functvals: [] } as unknown as NiceFunction
    expect(functionToEffects(f, { Rate: 1000 })).toEqual([{ kind: 'kill', target: 'enemyAll', rate: 1000, force: false, targetTraits: [] }])
  })
})

describe('即死の表示とランキング', () => {
  const opts = { ...base, allowStar: false, allowInstantDeath: true }
  const shooter = (): UnitSpec => {
    const u = unit([], [{ kind: 'damage', target: 'enemyAll', multiplier: 3000 } as Effect, kill(1000)])
    return { ...u, np: { ...u.np, damaging: true } }
  }
  it('宝具の即死で倒した敵には instant が付く', () => {
    const [r] = runQuestCalc([{ uid: 'a', spec: shooter(), ce: null }], null, quest(1000), rel, opts, [{ wave: 0, skills: [], cards: [{ actor: 'a', card: 'np' }], target: 0 }], true)
    expect(r.attacks[0].targets.map((t) => [t.instant, t.damage])).toEqual([[true, 1_000_000], [true, 1_000_000]])
  })
  it('ランキングは敵の HP で頭打ちにせず、味方を足しても対象の騎の宝具を撃つ', () => {
    const input = { helpers: [{ member: { uid: 'h', spec: unit([]), ce: null }, sel: {} }], mc: null, mcSel: {}, quest: quest(1000), wave: 0, target: 1, rel, opts: { ...opts, allowInstantDeath: false } }
    const res = rankNp(input, shooter(), null, {})!
    expect(res.hits.map((h) => h.index)).toEqual([0, 1])
    expect(res.main).toBeGreaterThan(0)
    expect(res.total).toBe(res.hits[0].damage + res.hits[1].damage)
  })
  it('カードを切るときは、宝具とカードの出し方から最大を選ぶ。2 枚なら Extra Attack も出る', () => {
    const input = { helpers: [], mc: null, mcSel: {}, quest: quest(1000), wave: 0, target: 0, rel, opts: { ...opts, allowInstantDeath: false } }
    const alone = rankNp(input, shooter(), null, {})!
    const one = rankNp({ ...input, cards: 1 }, shooter(), null, {})!
    const two = rankNp({ ...input, cards: 2 }, shooter(), null, {})!
    expect([alone.parts.length, one.parts.length]).toEqual([1, 2])
    expect(two.parts.map((p) => p.card === 'extra')).toEqual([false, false, false, true])
    expect(one.main).toBeGreaterThan(alone.main)
    expect(two.main).toBeGreaterThan(one.main)
  })
  it('殴りだけのときは宝具を撃たない。確定クリティカルのほうが大きい', () => {
    const input = { helpers: [], mc: null, mcSel: {}, quest: quest(1000), wave: 0, target: 0, rel, opts: { ...opts, allowInstantDeath: false }, np: false, cards: 3 }
    const normal = rankNp(input, shooter(), null, {})!
    const crit = rankNp({ ...input, crit: true }, shooter(), null, {})!
    expect(normal.parts.map((p) => p.card).includes('np')).toBe(false)
    expect(normal.parts.length).toBe(4)
    expect(crit.main).toBeGreaterThan(normal.main)
  })
  it('OC の指定で、宝具の OC の最低段階が変わる', () => {
    const base = shooter()
    const spec = { ...base, np: { ...base.np, effectsByOc: base.np.effectsByOc.map((list, i) => list.map((e) => (e.kind === 'damage' ? { ...e, multiplier: e.multiplier * (i + 1) } : e))) } }
    const input = { helpers: [], mc: null, mcSel: {}, quest: quest(1000), wave: 0, target: 0, rel, opts: { ...opts, allowInstantDeath: false } }
    const oc1 = rankNp(input, spec, null, {})!
    const oc5 = rankNp({ ...input, opts: { ...input.opts, minOc: 5 } }, spec, null, {})!
    expect(oc5.main).toBeGreaterThan(oc1.main)
  })
})
