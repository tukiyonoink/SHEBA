// 敵の常時効果（クラススキル等）の反映を確認する。
import { describe, expect, it } from 'vitest'
import { simulate } from '../simulate'
import type { Plan } from '../battleTypes'
import { calcDamage, DAMAGE_DEFAULTS } from '../formula'
import { enemyPassives } from '../quest'
import type { NiceSkill } from '../../data/atlasTypes'
import type { BuffEffect, EnemySpec, QuestSpec, Relations, UnitSpec } from '../types'

const rel: Relations = {
  classAttackRate: { saber: 1000, caster: 900 },
  classRelation: { saber: { saber: 1000, caster: 1000, avenger: 1000 }, moonCancer: { avenger: 1000 } },
  attributeRelation: { earth: { earth: 1000 } },
}
const opts = { allowPunch: false, allowCrit: false, overkillOnKillingHit: false }
const cond = { self: [], selfAnd: false, op: [], opAnd: false, holder: [], holderNegative: false }

function passive(buffType: string, value: number, extra: Partial<BuffEffect> = {}): BuffEffect {
  return { kind: 'buff', target: 'self', buffType, value, turn: -1, count: -1, rate: 1000, cond, targetTraits: [], ...extra }
}

function attacker(className = 'saber'): UnitSpec {
  return {
    key: 'a',
    svtId: 1,
    name: 'a',
    className,
    attribute: 'earth',
    traits: [],
    atk: 10000,
    isSupport: false,
    cards: ['arts', 'buster', 'quick'],
    cardHits: { arts: [100], buster: [100], quick: [100] },
    cardNpGain: 100,
    np: {
      name: 'np',
      card: 'arts',
      hits: [100],
      npGain: 100,
      effectsByOc: Array(5).fill([{ kind: 'damage', target: 'enemyAll', funcType: 'damageNp', multiplier: 4500, pierce: false }]),
      damaging: true,
      aoe: true,
    },
    npLevel: 1,
    skills: [],
    passives: [{ kind: 'gainNp', target: 'self', value: 10000, rate: 1000, targetTraits: [] }],
    npSeconds: 10,
    hasCardFix: false,
  }
}

/** 敵 1 体に宝具を 1 回撃って、与えたダメージを返す */
function dealt(enemy: Partial<EnemySpec>, unit = attacker()): number {
  const quest: QuestSpec = {
    name: 't',
    fieldTraits: [],
    waves: [[{ name: 'e', className: 'saber', attribute: 'earth', traits: [], hp: 1_000_000, tdRate: 1000, ...enemy }]],
  }
  const plan: Plan = { units: [unit], ces: [null], mc: null, npOrder: [[0]], skillUses: [] }
  return simulate(plan, quest, rel, opts).turns[0].nps[0].targets[0].damage
}

const dmg = (p: Partial<Parameters<typeof calcDamage>[0]>) =>
  calcDamage({ ...DAMAGE_DEFAULTS, attack: 10000, card: 'arts', isNp: true, damageRate: 4500, ...p })

describe('敵のパッシブ', () => {
  const base = dealt({})

  it('パッシブなしの基準値', () => expect(base).toBe(dmg({})))

  it('ダメージカット（固定値）で減る', () => {
    expect(dealt({ passives: [passive('subSelfdamage', 500)] })).toBe(base - 500)
  })

  it('防御アップで減り、防御ダウンで増える', () => {
    expect(dealt({ passives: [passive('upDefence', 200)] })).toBe(dmg({ defenseBuff: 1200 }))
    expect(dealt({ passives: [passive('downDefence', 200)] })).toBe(dmg({ defenseBuff: 800 }))
  })

  it('特殊耐性・宝具威力耐性・カード耐性', () => {
    expect(dealt({ passives: [passive('upSpecialdefence', 300)] })).toBe(dmg({ specialDefenseBuff: 300 }))
    expect(dealt({ passives: [passive('upDefenceNpdamage', 300)] })).toBe(dmg({ npDamageDefBuff: 300 }))
    expect(dealt({ passives: [passive('upDefencecommandall', 300)] })).toBe(dmg({ cardResist: 1300 }))
  })

  it('成功率が 100% 未満の効果は使わない', () => {
    expect(dealt({ passives: [passive('subSelfdamage', 500, { rate: 500 })] })).toBe(base)
  })

  it('特性の条件を満たさない敵には付かない', () => {
    expect(dealt({ traits: [1], passives: [passive('subSelfdamage', 500, { targetTraits: [2] })] })).toBe(base)
    expect(dealt({ traits: [2], passives: [passive('subSelfdamage', 500, { targetTraits: [2] })] })).toBe(base - 500)
  })

  it('攻撃側の条件つきの効果は、条件を満たす攻撃にだけ効く', () => {
    // 宝具（特性 4007）にだけ効くカット
    const onlyNp = passive('subSelfdamage', 500, { cond: { ...cond, op: [4007] } })
    expect(dealt({ passives: [onlyNp] })).toBe(base - 500)
    const onlyOther = passive('subSelfdamage', 500, { cond: { ...cond, op: [9999] } })
    expect(dealt({ passives: [onlyOther] })).toBe(base)
  })

  it('クラス相性の上書き（防御側）', () => {
    const rate5 = (type: 'force' | 'min' | 'max') =>
      passive('overwriteClassRelation', 0, { relations: [{ atkClass: 'moonCancer', defClass: 'avenger', rate: 5000, type }] })
    const mc = attacker('moonCancer')
    const classOf = (p: BuffEffect) => dealt({ className: 'avenger', passives: [p] }, mc)
    const plain = dealt({ className: 'avenger' }, mc)
    expect(classOf(rate5('force'))).toBe(dmg({ classAdvantage: 5000 }))
    expect(classOf(rate5('force'))).toBeGreaterThan(plain)
    // min は現在値（1.0）より小さいときだけ上書きするので変わらない。max は大きいので上書きされる
    expect(classOf(rate5('min'))).toBe(plain)
    expect(classOf(rate5('max'))).toBe(dmg({ classAdvantage: 5000 }))
    // 対象クラスが違う攻撃には効かない
    expect(dealt({ className: 'avenger', passives: [rate5('force')] }, attacker('saber'))).toBe(dealt({ className: 'avenger' }))
  })
})

/** Atlas の形をした敵のクラススキル（実データ「テオス・クリロノミア」と「対ムーンキャンサー防御脆性」の抜粋） */
function skill(functions: NiceSkill['functions']): NiceSkill {
  return { id: 1, num: 0, name: 's', priority: 0, coolDown: [0], functions }
}
function fn(buffType: string, sval: Record<string, unknown>, script: Record<string, unknown> = {}, target = 'self') {
  return {
    funcId: 1,
    funcType: 'addState',
    funcTargetType: target,
    funcTargetTeam: 'enemy',
    functvals: [],
    funcquestTvals: [],
    buffs: [{ id: 1, name: 'b', type: buffType, ckSelfIndv: [], ckOpIndv: [], script }],
    svals: [sval],
  }
}

describe('enemyPassives（Atlas データの変換）', () => {
  it('ダメージに効く効果だけを取り出し、値 0 や他者への効果は捨てる', () => {
    const out = enemyPassives([
      skill([
        fn('subSelfdamage', { Rate: 1000, Turn: -1, Count: -1, Value: 500 }),
        fn('upDefence', { Rate: 1000, Turn: 99999, Count: -1, Value: 0 }),
        fn('upAtk', { Rate: 1000, Turn: -1, Count: -1, Value: 300 }),
        fn('downTolerance', { Rate: 5000, Turn: -1, Count: -1, Value: 100 }, {}, 'ptOtherFull'),
        fn('upDefence', { Rate: 1000, Turn: -1, Count: -1, Value: 100 }, {}, 'ptOtherFull'),
      ]),
    ])
    expect(out.map((e) => [e.buffType, e.value])).toEqual([['subSelfdamage', 500]])
  })

  it('クラス相性の上書きは、防御側（defSide）を読む。成功率 5000 は 100% 以上なので有効', () => {
    const out = enemyPassives([
      skill([
        fn(
          'overwriteClassRelation',
          { Rate: 5000, Turn: -1, Count: -1 },
          { relationId: { atkSide: {}, defSide: { moonCancer: { avenger: { damageRate: 5000, type: 'overwriteForce' } } } } },
        ),
      ]),
    ])
    expect(out).toHaveLength(1)
    expect(out[0].rate).toBe(5000)
    expect(out[0].relations).toEqual([{ atkClass: 'moonCancer', defClass: 'avenger', rate: 5000, type: 'force' }])
    const q: QuestSpec = {
      name: 't',
      fieldTraits: [],
      waves: [[{ name: 'e', className: 'avenger', attribute: 'earth', traits: [], hp: 1_000_000, tdRate: 1000, passives: out }]],
    }
    const plan: Plan = { units: [attacker('moonCancer')], ces: [null], mc: null, npOrder: [[0]], skillUses: [] }
    expect(simulate(plan, q, rel, opts).turns[0].nps[0].targets[0].damage).toBe(dmg({ classAdvantage: 5000 }))
  })
})
