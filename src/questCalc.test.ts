import { describe, expect, it } from 'vitest'
import { runQuestCalc } from './questCalc'
import type { QcTurn } from './questCalc'
import type { Effect, QuestSpec, Relations, UnitSpec } from './engine/types'

const rel: Relations = {
  classAttackRate: { saber: 1000 },
  classRelation: { saber: { saber: 1000 } },
  attributeRelation: { earth: { earth: 1000 } },
}
const opts = { allowPunch: false, allowCrit: true, allowStar: true, overkillOnKillingHit: true }

function unit(key: string, passives: Effect[] = []): UnitSpec {
  const dmg: Effect[] = [{ kind: 'damage', target: 'enemyAll', funcType: 'damageNp', multiplier: 4500, pierce: false }]
  return {
    key, svtId: 1, name: key, className: 'saber', attribute: 'earth', traits: [], atk: 10000, cost: 0, isSupport: false,
    cards: ['arts', 'arts', 'buster', 'buster', 'quick'],
    cardHits: { arts: [100], buster: [100], quick: [100] },
    cardNpGain: 100,
    np: { name: 'np', card: 'arts', hits: [100], npGain: 0, effectsByOc: Array(5).fill(dmg), damaging: true, aoe: true },
    npLevel: 1, skills: [], passives, npSeconds: 10, hasCardFix: false,
  }
}
const full: Effect = { kind: 'gainNp', target: 'self', value: 10000, rate: 1000, targetTraits: [] }
const enemy = (name: string, hp: number) => ({ name, className: 'saber', attribute: 'earth', traits: [], hp, tdRate: 1000 })
const quest = (hps: number[]): QuestSpec => ({ name: 't', fieldTraits: [], waves: [hps.map((h, i) => enemy(`e${i}`, h))] })
const members = [unit('a', [full]), unit('b', [full]), unit('c')].map((spec) => ({ uid: spec.key, spec, ce: null }))
const turn = (cards: QcTurn['cards'], target = 0): QcTurn => ({ wave: 0, skills: [], cards, target })
const run = (q: QuestSpec, turns: QcTurn[]) => runQuestCalc(members, null, q, rel, opts, turns)

describe('手動のクエスト計算', () => {
  it('狙った敵を殴り、倒すと先頭の敵に移る', () => {
    const [r] = run(quest([100000, 100, 100000]), [turn([{ actor: 'c', card: 'buster' }, { actor: 'a', card: 'arts' }], 1)])
    expect(r.attacks[0].targets[0].index).toBe(1)
    expect(r.attacks[1].targets[0].index).toBe(0)
    expect(r.enemies[1].hpAfter).toBe(0)
    expect(r.enemies[2].hpAfter).toBe(100000)
  })

  it('宝具は前に撃った宝具の数だけ OC が上がり、通常カードでは上がらない', () => {
    const [r] = run(quest([1e7]), [turn([{ actor: 'c', card: 'arts' }, { actor: 'a', card: 'np' }, { actor: 'b', card: 'np' }])])
    expect(r.attacks.map((a) => a.oc)).toEqual([undefined, 1, 2])
  })

  it('NP の上限は宝具 Lv1 = 100%、Lv2〜4 = 200%、Lv5 = 300%。OC はゲージと段階アップで上がる', () => {
    const np = (value: number): Effect => ({ kind: 'gainNp', target: 'self', value, rate: 1000, targetTraits: [] })
    const up: Effect = { kind: 'buff', target: 'self', buffType: 'upChagetd', value: 2, turn: 3, count: 1, rate: 1000, cond: { self: [], selfAnd: false, op: [], opAnd: false, holder: [], holderNegative: false }, targetTraits: [] }
    const one = (npLevel: number, passives: Effect[], ignoreNp = false) => {
      const spec = { ...unit('a', passives), npLevel }
      const t = turn([{ actor: 'a', card: 'np' }])
      return runQuestCalc([{ uid: 'a', spec, ce: null }], null, quest([1e9]), rel, opts, [t], ignoreNp)[0]
    }
    for (const [lv, max] of [[1, 10000], [2, 20000], [4, 20000], [5, 30000]]) {
      const r = one(lv, [np(30000), np(10000)])
      expect(r.gauges.a).toBe(max)
      expect(r.attacks[0].oc).toBe(max / 10000)
    }
    expect(one(1, [np(10000), up]).attacks[0].oc).toBe(3)
    // 「NP を無視」で撃つときも、OC1 に段階アップを足す
    expect(one(1, [up], true).attacks[0].oc).toBe(3)
  })

  it('毎ターンの NP 増加は、条件を満たすときだけ。味方全体の分は前衛の全員に入る', () => {
    const regain = (buffType: 'regainNp' | 'regainNpParty', value: number, holder: number[] = []): Effect => ({ kind: 'buff', target: 'self', buffType, value, turn: -1, count: -1, rate: 1000, cond: { self: [], selfAnd: false, op: [], opAnd: false, holder, holderNegative: false }, targetTraits: [] })
    const specs = [unit('a', [regain('regainNp', 500, [2039]), regain('regainNpParty', 1000)]), unit('b')]
    const after = (field: number[]) =>
      runQuestCalc(specs.map((spec) => ({ uid: spec.key, spec, ce: null })), null, { ...quest([1e9]), fieldTraits: field }, rel, opts, [turn([])])[0].gaugesAfter
    expect(after([])).toEqual({ a: 1000, b: 1000 })
    expect(after([2039])).toEqual({ a: 1500, b: 1000 })
  })

  it('同じ騎の 3 枚で Extra Attack、アーツ 3 枚でカードを出した騎の NP +20%', () => {
    const [r] = run(quest([1e7]), [turn([{ actor: 'c', card: 'arts' }, { actor: 'c', card: 'arts' }, { actor: 'c', card: 'np' }])])
    // ゲージが足りない宝具は撃てない
    expect(r.cardErrors[2]).toBe('NP 不足')
    const [s] = run(quest([1e7]), [turn([{ actor: 'c', card: 'buster' }, { actor: 'c', card: 'buster' }, { actor: 'c', card: 'quick' }])])
    expect(s.attacks.map((a) => a.card)).toEqual(['buster', 'buster', 'quick', 'extra'])
    const [t] = run(quest([1e7]), [turn([{ actor: 'c', card: 'arts' }, { actor: 'c', card: 'arts' }, { actor: 'a', card: 'arts' }])])
    expect(t.gaugesAfter.c).toBeGreaterThanOrEqual(2000)
    expect(t.gaugesAfter.b).toBe(10000)
  })

  it('デッキの枚数を超えるカードは使えない', () => {
    const [r] = run(quest([1e7]), [turn([{ actor: 'c', card: 'quick' }, { actor: 'c', card: 'quick' }])])
    expect(r.cardErrors).toEqual([null, 'デッキの枚数を超えている'])
  })

  it('同じ wave の次のターンは HP を引き継ぎ、全滅後のターンは実行しない', () => {
    const c = [{ actor: 'c', card: 'buster' as const }]
    const [a, b] = run(quest([1e7]), [turn(c), turn(c)])
    expect(b.enemies[0].hp).toBe(a.enemies[0].hpAfter)
    const [, d] = run(quest([10]), [turn(c), turn(c)])
    expect(d.skipped).toBe(true)
  })

  it('コマンドコード・カード強化は、その札の攻撃だけに効く', () => {
    const dmg = (mod?: QcTurn['cards'][number]['mod']) => run(quest([1e7]), [turn([{ actor: 'c', card: 'buster', mod }, { actor: 'c', card: 'buster' }])])[0].attacks
    const base = dmg()
    const flat = dmg({ buffs: [{ buffType: 'addDamage', value: 1000, op: [], self: [] }] })
    const total = (a: (typeof base)[number]) => a.targets[0].damage
    expect(total(flat[0])).toBe(total(base[0]) + 1000)
    expect(total(flat[1])).toBe(total(base[1]))
    // 特攻（相手の特性が合うときだけ）
    const sp = (trait: number) => run(quest([1e7]), [turn([{ actor: 'c', card: 'buster', mod: { buffs: [{ buffType: 'upDamage', value: 500, op: [trait], self: [] }] } }])])[0].attacks[0].targets[0].damage
    expect(sp(9999)).toBe(total(base[0]))
  })

  it('手で足したバフは、そのターン（全Wave分は毎ターン）だけ効く', () => {
    const c = [{ actor: 'c', card: 'buster' as const }]
    const dmg = (turns: QcTurn[], m = members) => runQuestCalc(m, null, quest([1e7]), rel, opts, turns).map((r) => r.attacks[0].targets[0].damage)
    const [base] = dmg([turn(c)])
    const [up, after] = dmg([{ ...turn(c), manual: { c: { atk: 100 } } }, turn(c)])
    expect(up).toBeGreaterThan(base * 1.9)
    expect(after).toBe(base)
    // 敵のデバフ：色の条件が合うときだけ
    const [foe] = dmg([{ ...turn(c), manual: { e0: { buster: 100 } } }])
    expect(foe).toBeGreaterThan(base)
    expect(dmg([{ ...turn(c), manual: { e0: { arts: 100 } } }])[0]).toBe(base)
    const all = members.map((m) => (m.uid === 'c' ? { ...m, manual: { flat: 1000 } } : m))
    expect(dmg([turn(c), turn(c)], all)).toEqual([base + 1000, base + 1000])
  })
})
