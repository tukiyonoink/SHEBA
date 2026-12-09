import { describe, expect, it } from 'vitest'
import { simulate } from '../battle'
import type { Plan } from '../battle'
import type { BuffEffect, Effect, QuestSpec, Relations, UnitSpec } from '../types'

const rel: Relations = {
  classAttackRate: { saber: 1000, berserker: 1100, caster: 900 },
  classRelation: { saber: { saber: 1000, caster: 1000, lancer: 2000 }, berserker: { saber: 2000, caster: 2000 } },
  attributeRelation: { earth: { earth: 1000, human: 1100 } },
}
const opts = { allowPunch: false, allowCrit: false, overkillOnKillingHit: false }

const cond = { self: [], selfAnd: false, op: [], opAnd: false, holder: [], holderNegative: false }
function buff(buffType: string, value: number, target: BuffEffect['target'] = 'self', turn = 3, ckSelf: number[] = []): BuffEffect {
  return { kind: 'buff', target, buffType, value, turn, count: -1, rate: 1000, cond: { ...cond, self: ckSelf }, targetTraits: [] }
}

function unit(key: string, opt: Partial<UnitSpec> & { npEffects?: Effect[]; skills?: UnitSpec['skills'] } = {}): UnitSpec {
  const npEffects: Effect[] = opt.npEffects ?? [{ kind: 'damage', target: 'enemyAll', funcType: 'damageNp', multiplier: 4500, pierce: false }]
  return {
    key,
    svtId: 1,
    name: key,
    className: 'saber',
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
      hits: [20, 30, 50],
      npGain: 100,
      effectsByOc: [npEffects, npEffects, npEffects, npEffects, npEffects],
      damaging: true,
      aoe: true,
    },
    npLevel: 1,
    skills: opt.skills ?? [],
    passives: [],
    npSeconds: 10,
    hasCardFix: false,
    ...opt,
  }
}

function quest(hps: number[][], className = 'saber'): QuestSpec {
  return {
    name: 't',
    fieldTraits: [],
    waves: hps.map((w) => w.map((hp) => ({ name: 'e', className, attribute: 'earth', traits: [], hp, tdRate: 1000 }))),
  }
}

describe('damage formula', () => {
  it('matches a hand calculation without buffs', () => {
    // 10000 * 0.23 * 4.5 * 1.0(arts) * 1.0 * 1.0 * 1.0 * 0.9 = 9315
    const u = unit('a', { passives: [] })
    const plan: Plan = { units: [u], ces: [null], mc: null, npOrder: [[0]], skillUses: [] }
    const q = quest([[9000]])
    // ゲージを満たすため開始時に 100% チャージ
    u.passives = [{ kind: 'gainNp', target: 'self', value: 10000, rate: 1000, targetTraits: [] }]
    const r = simulate(plan, q, rel, opts)
    expect(r.ok).toBe(true)
    // ヒット分配で切り捨てるため合計は 9315 以下になる
    const total = Math.floor(10000 * 0.23 * 4.5 * 0.9) // 浮動小数の誤差で 9314
    const dealt = r.turns[0].nps[0].targets[0].damage
    expect(dealt).toBe(Math.floor((total * 20) / 100) + Math.floor((total * 30) / 100) + Math.floor((total * 50) / 100))
  })

  it('applies atk / card / np damage buffs and class advantage', () => {
    const u = unit('a', {
      className: 'berserker',
      passives: [
        { kind: 'gainNp', target: 'self', value: 10000, rate: 1000, targetTraits: [] },
        buff('upAtk', 200),
        buff('upCommandall', 500, 'self', 3, [4001]),
        buff('upCommandall', 300, 'self', 3, [4002]), // Buster 条件なので Arts 宝具には乗らない
        buff('upNpdamage', 300),
      ],
    })
    const plan: Plan = { units: [u], ces: [null], mc: null, npOrder: [[0]], skillUses: [] }
    const r = simulate(plan, quest([[1_000_000]]), rel, opts)
    // 10000*0.23*4.5*(1.0*1.5)*1.1(class)*2.0(vs saber)*1.0*0.9*(1.2)*(1.3)
    const expected = Math.floor(10000 * 0.23 * 4.5 * 1.5 * 1.1 * 2.0 * 0.9 * 1.2 * 1.3)
    const dealt = r.turns[0].nps[0].targets[0].damage
    expect(Math.abs(dealt - expected)).toBeLessThanOrEqual(3)
  })
})

describe('np gain', () => {
  it('computes arts refund with overkill (conservative)', () => {
    const u = unit('a', { passives: [{ kind: 'gainNp', target: 'self', value: 10000, rate: 1000, targetTraits: [] }] })
    const plan: Plan = { units: [u], ces: [null], mc: null, npOrder: [[0], [0]], skillUses: [] }
    // 敵 HP 1 → 1 ヒット目で撃破、2・3 ヒット目がオーバーキル（1.5 倍）
    const r = simulate(plan, quest([[1, 1, 1], [1]]), rel, opts)
    // 1 ヒット: 100 * 3 = 300、OK ヒット: floor(300*1.5) = 450。 1 体あたり 300+450+450 = 1200、3 体で 3600
    expect(r.turns[0].nps[0].refund).toBe(3600)
    expect(r.ok).toBe(false)
    expect(r.failKind).toBe('gauge')
  })

  it('loops when refund reaches 100%', () => {
    const u = unit('a', {
      passives: [
        { kind: 'gainNp', target: 'self', value: 10000, rate: 1000, targetTraits: [] },
        buff('upDropnp', 1000), // NP 獲得量 +100%
        buff('upCommandall', 1000, 'self', -1, [4001]), // Arts +100%
      ],
    })
    const plan: Plan = { units: [u], ces: [null], mc: null, npOrder: [[0], [0]], skillUses: [] }
    const r = simulate(plan, quest([[1, 1, 1], [1]]), rel, opts)
    // 1 ヒット: 100*3*2*2 = 1200、OK: 1800 → 1 体 4800、3 体で 14400
    expect(r.turns[0].nps[0].refund).toBe(14400)
    expect(r.ok).toBe(true)
  })
})

describe('skills and turns', () => {
  it('expires 1-turn buffs and respects cooldown', () => {
    const skill = {
      owner: 'svt' as const,
      slot: 0,
      name: 's',
      cooldown: 5,
      effects: [buff('upAtk', 1000, 'self', 1) as Effect, { kind: 'gainNp', target: 'self', value: 10000, rate: 1000, targetTraits: [] } as Effect],
      relevant: true,
      needsTarget: false,
    }
    const u = unit('a', { skills: [skill] })
    const plan: Plan = { units: [u], ces: [null], mc: null, npOrder: [[0]], skillUses: [{ turn: 1, actor: 0, slot: 0 }] }
    const r = simulate(plan, quest([[17000]]), rel, opts)
    // 攻撃 +100% で 9315*2 = 18630 > 17000
    expect(r.ok).toBe(true)
    const plan2: Plan = {
      ...plan,
      npOrder: [[0], [0]],
      skillUses: [
        { turn: 1, actor: 0, slot: 0 },
        { turn: 2, actor: 0, slot: 0 },
      ],
    }
    const r2 = simulate(plan2, quest([[1], [1]]), rel, opts)
    expect(r2.failKind).toBe('cooldown')
  })

  it('kills remaining enemy with the weakest card when punching is allowed', () => {
    const u = unit('a', { passives: [{ kind: 'gainNp', target: 'self', value: 10000, rate: 1000, targetTraits: [] }] })
    const plan: Plan = { units: [u], ces: [null], mc: null, npOrder: [[0]], skillUses: [] }
    // 宝具 9315（ヒット切り捨て後 9315）で倒せない 12000 の敵。残り 2685。
    // 最弱カード: Quick 2 枚目 10000*0.23*0.96*0.9 = 1987 → 足りない / Arts 1 枚目ではなく 2 枚目扱い
    const q = quest([[12000]])
    expect(simulate(plan, q, rel, { ...opts, allowPunch: true }).ok).toBe(false)
    // 残り 1500 なら Quick でも倒せる
    expect(simulate(plan, quest([[9314 + 1500]]), rel, { ...opts, allowPunch: true }).ok).toBe(true)
    expect(simulate(plan, quest([[9314 + 1500]]), rel, opts).ok).toBe(false)
  })
})
