// オーダーチェンジ（前衛 3 騎＋控え、礼装スキルで入れ替え）の確認。
import { describe, expect, it } from 'vitest'
import { simulate, orderedUses } from '../simulate'
import type { Plan, SkillUse } from '../battleTypes'
import { searchParties } from '../../search/parties'
import type { Solution, SearchInput } from '../../search/types'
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

const ocSkill: SkillSpec = {
  owner: 'mc',
  slot: 0,
  name: 'オーダーチェンジ',
  cooldown: 15,
  effects: [],
  relevant: false,
  needsTarget: false,
  orderChange: true,
}
const ocMc: McSpec = { key: 'mc:oc', mcId: 20, name: '戦闘服', level: 10, skills: [ocSkill] }

const quest = (hps: number[][]): QuestSpec => ({
  name: 't',
  fieldTraits: [],
  waves: hps.map((w) => w.map((hp) => ({ name: 'e', className: 'saber', attribute: 'earth', traits: [], hp, tdRate: 1000 }))),
})

/** T2 に前衛 index `out` と控え（index 3）を入れ替える */
const swap = (turn: number, out: number): SkillUse => ({ turn, actor: 'mc', slot: 0, target: out, swapIn: 3 })

describe('オーダーチェンジのシミュレーション', () => {
  // 宝具 4500%・ATK 10000 の基準ダメージは 9315
  const A = () => unit('A', { npMul: 4500, skills: [skill('全体 ATK+100%', [buff('upAtk', 1000, 'ptAll')])] })
  const X = () => unit('X')
  const Y = () => unit('Y')
  const D = () => unit('D', { npMul: 4500, skills: [skill('Dの自己バフ', [buff('upAtk', 1000, 'self')])] })
  const dmgOf = (r: ReturnType<typeof simulate>, turn: number) => r.turns[turn - 1].nps[0].targets[0].damage

  it('控えは全体バフを受けず、入れ替わったあとのバフは受ける', () => {
    // T1 に A が全体バフ（3 ターン継続）。D は控えなので受けない。T2 に Y と D を入れ替えて D が宝具
    const plan: Plan = {
      units: [A(), X(), Y(), D()],
      ces: [null, null, null, null],
      mc: ocMc,
      npOrder: [[0], [3]],
      skillUses: [{ turn: 1, actor: 0, slot: 0 }, swap(2, 2)],
    }
    const r = simulate(plan, quest([[9000], [9000]]), rel, opts)
    expect(r.ok).toBe(true)
    expect(dmgOf(r, 2)).toBe(9315) // バフなし（A の全体バフは控えの D に届いていない）
    // 入れ替えのあとに A が全体バフを使えば D にも乗る（バフ 2 倍相当）
    const late: Plan = { ...plan, skillUses: [swap(2, 2), { turn: 2, actor: 0, slot: 0 }] }
    const r2 = simulate(late, quest([[9000], [9000]]), rel, opts)
    expect(dmgOf(r2, 2)).toBe(18630)
  })

  it('控えは宝具も撃てず、スキルも使えない（入れ替える前）', () => {
    const base: Plan = {
      units: [A(), X(), Y(), D()],
      ces: [null, null, null, null],
      mc: ocMc,
      npOrder: [[3]],
      skillUses: [],
    }
    const r = simulate(base, quest([[1000]]), rel, opts)
    expect(r.ok).toBe(false)
    expect(r.failKind).toBe('invalid')
    const r2 = simulate({ ...base, npOrder: [[0]], skillUses: [{ turn: 1, actor: 3, slot: 0 }] }, quest([[1000]]), rel, opts)
    expect(r2.ok).toBe(false)
  })

  it('下がった騎は宝具もスキルも使えない', () => {
    const base: Plan = {
      units: [A(), X(), Y(), D()],
      ces: [null, null, null, null],
      mc: ocMc,
      npOrder: [[0], [0]],
      skillUses: [swap(2, 0)],
    }
    expect(simulate(base, quest([[1000], [1000]]), rel, opts).failKind).toBe('invalid')
    const useAfter: Plan = { ...base, npOrder: [[0], [3]], skillUses: [swap(2, 0), { turn: 3, actor: 0, slot: 0 }] }
    expect(simulate(useAfter, quest([[1000], [1000], [1000]]), rel, opts).ok).toBe(false)
  })

  it('サポートは控えに下げられるが前衛には出せず、前衛でない騎・控えでない騎も指定できない', () => {
    const sup = unit('S', { support: true })
    const mk = (use: SkillUse, units = [A(), sup, Y(), D()]): Plan => ({
      units,
      ces: units.map(() => null),
      mc: ocMc,
      npOrder: [[0], [0]],
      skillUses: [use],
    })
    const q = quest([[1000], [1000]])
    expect(simulate(mk(swap(2, 1)), q, rel, opts).failKind).not.toBe('cooldown') // サポートを下げるのは可
    expect(simulate(mk({ ...swap(2, 0), target: 0, swapIn: 3 }, [A(), Y(), D(), sup]), q, rel, opts).failKind).toBe('cooldown') // サポートを前衛に出す
    expect(simulate(mk({ ...swap(2, 0), swapIn: 1 }), q, rel, opts).failKind).toBe('cooldown') // 前衛どうし
    expect(simulate(mk({ ...swap(2, 3), swapIn: 0 }), q, rel, opts).failKind).toBe('cooldown') // 控えを下げる
    expect(simulate({ ...mk(swap(2, 0)), npOrder: [[0], [3]] }, q, rel, opts).ok).toBe(true)
  })

  it('クールタイムが長いので 1 回しか使えない', () => {
    const u = [A(), X(), Y(), D(), unit('E', { npMul: 4500 })]
    const plan: Plan = {
      units: u,
      ces: u.map(() => null),
      mc: ocMc,
      npOrder: [[0], [3], [3]],
      skillUses: [swap(2, 2), { turn: 3, actor: 'mc', slot: 0, target: 0, swapIn: 4 }],
    }
    expect(simulate(plan, quest([[1000], [1000], [1000]]), rel, opts).failKind).toBe('cooldown')
  })

  it('スキルの使用順：下がる騎のスキル → オーダーチェンジ → その他', () => {
    const uses: SkillUse[] = [
      { turn: 2, actor: 1, slot: 0 },
      { turn: 2, actor: 'mc', slot: 0, target: 0, swapIn: 3 },
      { turn: 2, actor: 3, slot: 0 },
      { turn: 2, actor: 0, slot: 0 },
      { turn: 1, actor: 1, slot: 1 },
    ]
    expect(orderedUses(uses, 2).map((u) => `${u.actor}`)).toEqual(['0', 'mc', '1', '3'])
    expect(orderedUses(uses, 1)).toEqual([uses[4]])
  })
})

describe('オーダーチェンジを使う編成の探索', () => {
  // 1 Wave 目（HP 20000）は、A の宝具に X の ATK アップと Y の宝具威力アップの両方が要る
  // （片方だと 13972 で足りない）。2 Wave 目（HP 18000）は D の宝具（18630）が要る。
  // 前衛は 3 騎なので、A・X・Y で 1 Wave 目を倒し、D を控えに置いて 2 ターン目に入れ替えるしかない。
  const A = () => unit('A', { npMul: 4500 })
  const X = () => unit('X', { skills: [skill('ATK+50%', [buff('upAtk', 500, 'ptAll')])] })
  const Y = () => unit('Y', { skills: [skill('宝具威力+50%', [buff('upNpdamage', 500, 'ptAll')])] })
  const D = () => unit('D', { npMul: 9000 })

  const input = (allowOrderChange: boolean, mcs: McSpec[] = [ocMc]): SearchInput => ({
    quest: quest([[20000], [18000]]),
    rel,
    owned: [A(), X(), Y(), D()],
    supports: [],
    ces: [],
    supportCes: [],
    mcs,
    settings: {
      ...opts,
      maxNpPerWave: 1,
      skillSeconds: 2,
      punchSeconds: 2,
      timeLimitMs: 20000,
      maxResults: 20,
      criteria: ['orderChange', 'time', 'skills', 'freeCe'],
      allowOrderChange,
    },
  })
  const run = (i: SearchInput) => {
    const sols: Solution[] = []
    for (const r of searchParties(i)) if ('plan' in r) sols.push(r)
    return sols
  }

  it('前衛だけでは解けず、オーダーチェンジありなら見つかる', () => {
    expect(run(input(false))).toHaveLength(0)
    const sols = run(input(true))
    expect(sols.length).toBeGreaterThan(0)
    // 入れ替えを使わずに解ける編成は無いので、どの解も入れ替えが 1 回（他の騎を控えにした別解もありうる）
    for (const s of sols) expect(s.metrics.orderChange).toBe(1)
    // D を控えに置き、2 ターン目に入れ替える解がある（1 ターン目から入れ替える別解もありうる）
    const best = sols.find((s) => s.plan.units[3].key === 'D' && s.plan.skillUses.some((u) => u.swapIn !== undefined && u.turn === 2))!
    expect(best.plan.units).toHaveLength(4)
    const oc = best.plan.skillUses.find((u) => u.swapIn !== undefined)!
    expect(oc.turn).toBe(2)
    expect(oc.swapIn).toBe(3)
    expect(best.sim.ok).toBe(true)
    // 2 ターン目の宝具は入れ替わった D が撃つ
    expect(best.sim.turns[1].nps[0].actor).toBe(3)
  })

  it('オーダーチェンジのある礼装を持っていなければ探さない', () => {
    const plain: McSpec = { key: 'mc:plain', mcId: 1, name: '標準', level: 10, skills: [] }
    expect(run(input(true, [plain]))).toHaveLength(0)
  })
})
