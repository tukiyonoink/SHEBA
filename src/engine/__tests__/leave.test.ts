// 自爆・退避（宝具の直後に倒れる、ターン終了時に倒れる、控えが自動で出る）の確認。
import { describe, expect, it } from 'vitest'
import { orderedUses, simulate } from '../battle'
import type { Plan, SkillUse } from '../battle'
import { compareSolutions, searchParties } from '../search'
import type { SearchInput, Solution } from '../search'
import type { BuffEffect, Effect, McSpec, QuestSpec, Relations, SkillSpec, UnitSpec } from '../types'

const rel: Relations = {
  classAttackRate: { saber: 1000 },
  classRelation: { saber: { saber: 1000 } },
  attributeRelation: { earth: { earth: 1000 } },
}
const opts = { allowPunch: false, allowCrit: false, overkillOnKillingHit: false }
const cond = { self: [], selfAnd: false, op: [], opAnd: false, holder: [], holderNegative: false }
const startFull: Effect = { kind: 'gainNp', target: 'self', value: 10000, rate: 1000, targetTraits: [] }

function buff(buffType: string, value: number, target: BuffEffect['target'], turn = 3): BuffEffect {
  return { kind: 'buff', target, buffType, value, turn, count: -1, rate: 1000, cond, targetTraits: [] }
}
function skill(name: string, effects: Effect[], cooldown = 5): SkillSpec {
  return { owner: 'svt', slot: 0, name, cooldown, effects, relevant: true, needsTarget: false }
}

/** NP 倍率 npMul（千分率）、開始時に NP 100% の騎。damaging=false なら宝具を持たない（バフ役） */
function unit(key: string, o: { npMul?: number; skills?: SkillSpec[]; support?: boolean } = {}): UnitSpec {
  const effects: Effect[] = o.npMul
    ? [{ kind: 'damage', target: 'enemyAll', funcType: 'damageNp', multiplier: o.npMul, pierce: false }]
    : []
  return {
    key,
    svtId: 1,
    name: key,
    className: 'saber',
    attribute: 'earth',
    traits: [],
    atk: 10000,
    isSupport: !!o.support,
    cards: ['arts', 'buster', 'quick'],
    cardHits: { arts: [100], buster: [100], quick: [100] },
    cardNpGain: 100,
    np: {
      name: 'np',
      card: 'arts',
      hits: [100],
      npGain: 0,
      effectsByOc: Array(5).fill(effects),
      damaging: !!o.npMul,
      aoe: true,
    },
    npLevel: 1,
    skills: o.skills ?? [],
    passives: [startFull],
    npSeconds: 10,
    hasCardFix: false,
  }
}


const quest = (hps: number[][]): QuestSpec => ({
  name: 't',
  fieldTraits: [],
  waves: hps.map((w) => w.map((hp) => ({ name: 'e', className: 'saber', attribute: 'earth', traits: [], hp, tdRate: 1000 }))),
})

const dieAfterNp: Effect = { kind: 'leave', target: 'self', mode: 'death', timing: 'immediate', turns: 1, targetTraits: [] }

/** 宝具の効果に extra を足した騎 */
function withNp(u: UnitSpec, extra: Effect[]): UnitSpec {
  return { ...u, np: { ...u.np, effectsByOc: u.np.effectsByOc.map((e) => [...e, ...extra]) } }
}

describe('自爆のシミュレーション', () => {
  const dmgOf = (r: ReturnType<typeof simulate>, turn: number) => r.turns[turn - 1].nps[0].targets[0].damage
  const plan = (units: UnitSpec[], npOrder: number[][], skillUses: SkillUse[] = []): Plan => ({
    units,
    ces: units.map(() => null),
    mc: null,
    npOrder,
    skillUses,
  })

  it('宝具で自爆した騎は、次のターンから宝具を撃てない', () => {
    const arash = withNp(unit('Arash', { npMul: 4500 }), [dieAfterNp])
    const r = simulate(plan([arash, unit('X'), unit('Y')], [[0], [0]]), quest([[1000], [1000]]), rel, opts)
    expect(r.ok).toBe(false)
    expect(r.failKind).toBe('invalid')
    expect(r.failTurn).toBe(2)
    expect(r.leaves).toBe(1)
  })

  it('控えがいれば、ターンの終わりに空いた枠へ自動で出る（スキルも使える）', () => {
    const arash = withNp(unit('Arash', { npMul: 4500 }), [dieAfterNp])
    const D = unit('D', { npMul: 4500 })
    const r = simulate(plan([arash, unit('X'), unit('Y'), D], [[0], [3]]), quest([[1000], [1000]]), rel, opts)
    expect(r.ok).toBe(true)
    expect(r.leaves).toBe(1)
    expect(r.turns[1].frontStart).toEqual([3, 1, 2]) // 倒れた枠（先頭）に控えが入る
  })

  it('同じターンに自爆した騎の分の宝具を、あとの騎が撃つ順でも倒れた騎は撃てない', () => {
    const chen = withNp(unit('Chen', { npMul: 4500 }), [{ ...dieAfterNp, target: 'ptFirstOther' }])
    // 陳宮が先に撃つと、自分以外の先頭（index 0 の X）が倒れ、X は撃てない
    const X = unit('X', { npMul: 4500 })
    const r = simulate(plan([X, chen, unit('Y')], [[1, 0]]), quest([[12000]]), rel, opts)
    expect(r.failKind).toBe('invalid')
    const ok = simulate(plan([X, chen, unit('Y')], [[0, 1]]), quest([[12000]]), rel, opts)
    expect(ok.ok).toBe(true)
    expect(ok.turns[0].nps).toHaveLength(2)
  })

  it('2 回目の使用でだけ自爆する（蛇女房）', () => {
    const TRAIT = 10028
    const snake = withNp(unit('Snake', { npMul: 4500 }), [
      { ...dieAfterNp, targetTraits: [TRAIT] },
      { ...buff('addIndividuality', TRAIT, 'self', -1), turn: -1 },
    ])
    // 宝具のたびに NP が戻るよう、毎ターン開始時の NP 100% を足す（スキル CT 1 で再装填）
    const refill = skill('再装填', [{ kind: 'gainNp', target: 'self', value: 10000, rate: 1000, targetTraits: [] }], 1)
    const u = { ...snake, skills: [refill] }
    const p = plan([u, unit('X'), unit('Y')], [[0], [0], [0]], [
      { turn: 2, actor: 0, slot: 0 },
      { turn: 3, actor: 0, slot: 0 },
    ])
    const r = simulate(p, quest([[1000], [1000], [1000]]), rel, opts)
    expect(r.turns[0].frontStart).toEqual([0, 1, 2])
    expect(r.turns[1].frontStart).toEqual([0, 1, 2]) // 1 回目は倒れない
    expect(r.ok).toBe(false) // 2 回目で倒れて、3 ターン目は使えない
    expect(r.failTurn).toBe(3)
  })

  it('ターン終了時の即死・攻撃したら即死・遅延即死', () => {
    const endDeath: Effect = { kind: 'leave', target: 'self', mode: 'death', timing: 'turnEnd', turns: 1, targetTraits: [] }
    const refill = skill('再装填', [{ kind: 'gainNp', target: 'self', value: 10000, rate: 1000, targetTraits: [] }], 1)
    const mk = (e: Effect) => ({ ...unit('A', { npMul: 4500 }), skills: [skill('s', [e], 5), refill] })
    const q = quest([[1000], [1000], [1000]])
    const refills: SkillUse[] = [
      { turn: 2, actor: 0, slot: 1 },
      { turn: 3, actor: 0, slot: 1 },
    ]
    // 使ったターンの終わりに倒れる：同じターンの宝具は撃てるが次のターンは撃てない
    const r = simulate(plan([mk(endDeath), unit('X'), unit('Y')], [[0], [0]], [{ turn: 1, actor: 0, slot: 0 }, refills[0]]), q, rel, opts)
    expect(r.turns[0].nps).toHaveLength(1)
    expect(r.ok).toBe(false) // 次のターンは使えない
    // 3 ターン後（使ったターンを含めて 3 ターン目の終わり）
    const late = simulate(
      plan([mk({ ...endDeath, turns: 3 }), unit('X'), unit('Y')], [[0], [0], [0]], [{ turn: 1, actor: 0, slot: 0 }, ...refills]),
      q,
      rel,
      opts,
    )
    expect(late.ok).toBe(true)
    expect(late.leaves).toBe(1)
    // 攻撃したターンだけ（宝具を撃たなければ死なない）
    const after: Effect = { ...endDeath, timing: 'afterAttack' }
    const idle = simulate(plan([mk(after), unit('X', { npMul: 4500 }), unit('Y')], [[1], [0]], [{ turn: 1, actor: 0, slot: 0 }, refills[0]]), quest([[1000], [1000]]), rel, opts)
    expect(idle.leaves).toBe(0)
    expect(idle.turns[1].frontStart).toEqual([0, 1, 2])
  })

  it('退避は控えと入れ替わり、控えがいなければ何も起きない', () => {
    const retreat: Effect = { kind: 'leave', target: 'self', mode: 'retreat', timing: 'turnEnd', turns: 1, targetTraits: [] }
    const mk = () => ({ ...unit('C', { npMul: 4500 }), skills: [skill('退避', [retreat], 5)] })
    const q = quest([[1000], [1000]])
    const withSub = simulate(plan([mk(), unit('X'), unit('Y'), unit('D', { npMul: 4500 })], [[0], [3]], [{ turn: 1, actor: 0, slot: 0 }]), q, rel, opts)
    expect(withSub.ok).toBe(true)
    expect(withSub.turns[1].frontStart).toEqual([3, 1, 2])
    const alone = simulate(plan([mk(), unit('X', { npMul: 4500 }), unit('Y')], [[0], [1]], [{ turn: 1, actor: 0, slot: 0 }]), q, rel, opts)
    expect(alone.ok).toBe(true) // 退避できないので残る
  })
})

describe('自爆する騎を使う編成の探索', () => {
  // 1 Wave 目（HP 20000）は、A の宝具に X の ATK アップと Y の宝具威力アップの両方が要る。A は宝具で自爆する。
  // 2 Wave 目（HP 18000）は D の宝具（18630）が要る。D は控えにいて、A が倒れたターンの終わりに自動で前衛に出る。
  const A = () => withNp(unit('A', { npMul: 4500 }), [dieAfterNp])
  const X = () => unit('X', { skills: [skill('ATK+50%', [buff('upAtk', 500, 'ptAll')])] })
  const Y = () => unit('Y', { skills: [skill('宝具威力+50%', [buff('upNpdamage', 500, 'ptAll')])] })
  const D = () => unit('D', { npMul: 9000 })
  const input = (owned: UnitSpec[]): SearchInput => ({
    quest: quest([[20000], [18000]]),
    rel,
    owned,
    supports: [],
    ces: [],
    supportCes: [],
    mcs: [],
    settings: {
      ...opts,
      maxNpPerWave: 1,
      skillSeconds: 2,
      punchSeconds: 2,
      timeLimitMs: 20000,
      maxResults: 20,
      criteria: ['orderChange', 'time', 'skills', 'freeCe'],
      allowOrderChange: false,
    },
  })
  const run = (i: SearchInput) => {
    const sols: Solution[] = []
    for (const r of searchParties(i)) if ('plan' in r) sols.push(r)
    return sols.sort((a, b) => compareSolutions(a.metrics, b.metrics, i.settings.criteria))
  }

  it('自爆のあと控えが撃つ編成が見つかる（控えが無いと 2 ターン目に撃てる騎がいない）', () => {
    expect(run(input([A(), X(), Y()]))).toHaveLength(0)
    const sols = run(input([A(), X(), Y(), D()]))
    expect(sols.length).toBeGreaterThan(0)
    const best = sols[0]
    expect(best.sim.ok).toBe(true)
    expect(best.metrics.orderChange).toBe(1) // 自爆 1 回
    expect(best.plan.units[3].key).toBe('D')
    expect(best.sim.turns[1].nps[0].actor).toBe(3)
  })


  it('自爆が 2 回続く編成（前衛 3 騎＋控え 2 騎の 5 騎）も見つかる', () => {
    const a = () => withNp(unit('A', { npMul: 4500 }), [dieAfterNp])
    const b = () => withNp(unit('B', { npMul: 4500 }), [dieAfterNp])
    const d = () => withNp(unit('D', { npMul: 4500 }), [dieAfterNp])
    // 全体バフは、使ったときに前衛にいる騎にしか掛からないので、X・Y は毎ターン使えるスキル（CT 1）にする
    const x = () => unit('X', { skills: [skill('ATK+50%', [buff('upAtk', 500, 'ptAll', 1)], 1)] })
    const y = () => unit('Y', { skills: [skill('宝具威力+50%', [buff('upNpdamage', 500, 'ptAll', 1)], 1)] })
    const i = (owned: UnitSpec[]): SearchInput => ({ ...input(owned), quest: quest([[20000], [20000], [20000]]) })
    // 4 騎では 3 回目の宝具を撃つ騎がいない
    expect(run(i([a(), b(), x(), y()]))).toHaveLength(0)
    const sols = run(i([a(), b(), d(), x(), y()]))
    expect(sols.length).toBeGreaterThan(0)
    expect(sols[0].sim.ok).toBe(true)
    expect(sols[0].plan.units).toHaveLength(5)
    expect(sols[0].metrics.orderChange).toBe(3) // 3 騎とも宝具で自爆する
  })

  it('並列探索：分けたものを合わせると、分けない探索と同じ解が見つかる', () => {
    const owned = [A(), X(), Y(), D()]
    const all = run(input(owned))
    const parts = [0, 1, 2].flatMap((index) => run({ ...input(owned), shard: { index, count: 3 } }))
    const sig = (l: Solution[]) => new Set(l.map((x) => x.signature))
    expect(all.length).toBeGreaterThan(0)
    for (const x of sig(all)) expect(sig(parts).has(x)).toBe(true)
  })
})
