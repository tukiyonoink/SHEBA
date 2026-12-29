// 実データで、変身・攻撃時の発動・スターなどがクエスト計算に反映されることを確かめる。LIVE=1 で実行（npm run data が先に必要）。
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { NiceServant } from '../../data/atlasTypes'
import { runQuestCalc } from '../../questCalc'
import type { QcCard, QcMember, QcSkill, QcTurn } from '../../questCalc'
import { buildUnit } from '../parse'
import type { ClassBoardInput } from '../parse'
import { MAGIC_BULLET } from '../types'
import type { EnemySpec, QuestSpec, Relations, SimOptions } from '../types'

const data = join(import.meta.dirname, '..', '..', '..', 'public', 'data', 'JP')
const load = <T>(p: string) => JSON.parse(readFileSync(join(data, p), 'utf8')) as T
const live = !!process.env.LIVE && existsSync(join(data, 'basic_servant.json'))

const opts: SimOptions = { allowPunch: false, allowCrit: true, allowStar: true, overkillOnKillingHit: true, randomRate: 1, allowBenchSkills: false } as SimOptions
const enemy = (over: Partial<EnemySpec> = {}): EnemySpec => ({ name: 'e', className: 'ruler', attribute: 'earth', traits: [], hp: 90_000_000, tdRate: 1000, ...over })
const quest = (n = 1, over: Partial<EnemySpec> = {}): QuestSpec => ({ name: 't', fieldTraits: [], waves: [Array.from({ length: n }, () => enemy(over))] })

function member(uid: string, id: number, level = 90, boards: ClassBoardInput[] = []): QcMember {
  const svt = load<NiceServant>(`servants/${id}.json`)
  const spec = buildUnit(uid, svt, { level, npLevel: 1, skillLevels: [10, 10, 10], appendLevels: [0, 0, 0, 0, 0], fouAtk: 1000 }, false, boards)
  return { uid, spec, ce: null }
}
const S = (slot: number, actor = 'a', target?: string): QcSkill => ({ actor, slot, target, enemy: 0 })
const C = (card: QcCard['card'], actor = 'a'): QcCard => ({ actor, card })
const turn = (skills: QcSkill[], cards: QcCard[]): QcTurn => ({ wave: 0, skills, cards, target: 0 })

describe.skipIf(!live)('実データの効果', () => {
  const rel = live ? load<Relations>('relations.json') : (undefined as unknown as Relations)
  const run = (m: QcMember[], turns: QcTurn[], q = quest()) => runQuestCalc(m, null, q, rel, opts, turns, true)
  const dmg = (r: ReturnType<typeof run>[number], i = 0) => r.attacks[i].targets[0].damage

  it('蒼崎青子：宝具でスーパー青子に変身し、次の宝具が全体攻撃になる', () => {
    const a = member('a', 2501400)
    const r = run([a], [turn([S(1)], [C('np')]), turn([], [C('np')]), turn([], [C('buster')])], quest(3))
    expect(r[0].attacks[0].targets).toHaveLength(0)
    expect(r[1].specs.a.np.name).toBe('アースライト・スターボゥ')
    expect(r[1].specs.a.skills[0].name).toBe('ミルキーウェイを探して EX')
    // 自転 A の毎ターン NP は変身で解除される（残るのはスーパー青子の自転 B）
    expect(r[1].buffs.a.filter((b) => b.type === 'regainNpParty')).toHaveLength(1)
    expect(r[1].attacks[0].targets).toHaveLength(3)
    // 変身後の Buster は全体攻撃
    expect(r[2].attacks[0].targets).toHaveLength(3)
    // スキル CT は引き継ぐ（T1 に使ったスキル 2 はまだ使えない）
    expect(r[1].cooldowns.a[1]).toBeGreaterThan(0)
  })

  it('蒼崎青子：魔弾は通常攻撃で 1 個、Extra Attack で全部使い、攻撃力が上がる', () => {
    const count = (b: { type: string; label: string }[]) => Number(b.find((x) => x.type === 'magicBullet')?.label.split('×')[1] ?? 0)
    const a = member('a', 2501400)
    const r = run([a], [turn([S(0)], [C('buster')]), turn([], [C('arts')])])
    const have = count(r[0].buffs.a)
    expect(have).toBe(5)
    expect(count(r[1].buffs.a)).toBe(have - 1)
    const none = run([{ ...a, spec: { ...a.spec, magicBullet: false } }], [turn([S(0)], [C('buster')])])
    expect(dmg(r[0])).toBeGreaterThan(dmg(none[0]) * 1.3)
    expect(a.spec.transform!.passives.some((e) => e.kind === 'buff' && e.trigger?.effects.some((x) => x.kind === 'buff' && x.grants?.includes(MAGIC_BULLET)))).toBe(true)
  })

  it('ジキル＆ハイド：宝具でハイドに変身する', () => {
    const r = run([member('a', 600700)], [turn([], [C('np')]), turn([S(0)], [C('buster')])])
    expect(r[1].specs.a.className).toBe('berserker')
    expect(r[1].skillErrors).toEqual([null])
    expect(r[1].buffs.a.some((b) => b.label.includes('Buster'))).toBe(true)
  })

  it('アルトリア〔オルタ〕：Buster 攻撃時の NP 獲得は 3 回まで', () => {
    const m = member('a', 100200)
    const gain = (skills: QcSkill[]) => {
      const r = run([m], [turn(skills, [C('buster'), C('buster')]), turn([], [C('buster'), C('buster')])])
      return r[1].gaugesAfter.a
    }
    expect(gain([S(0)]) - gain([])).toBe(3000)
  })

  it('清姫・スカサハ：攻撃時の NP 獲得', () => {
    for (const [id, slot, up, count] of [[301300, 2, 2000, 3], [701300, 1, 1000, 0]] as const) {
      const m = member('a', id)
      const r = run([m], [turn([S(slot)], [C('buster')])])
      const base = run([m], [turn([], [C('buster')])])
      // 清姫は相手がやけどのときだけ（やけどが無ければ増えない）
      expect(r[0].gaugesAfter.a - base[0].gaugesAfter.a).toBe(count ? up : 0)
    }
    const burn = run([member('a', 701300)], [turn([], [C('np')]), turn([S(1)], [C('buster')])])
    const none = run([member('a', 701300)], [turn([], [C('np')]), turn([], [C('buster')])])
    expect(burn[1].gaugesAfter.a - none[1].gaugesAfter.a).toBe(1000)
  })

  it('佐々木小次郎・荊軻：Quick 攻撃で敵にデバフが付く', () => {
    for (const [id, type] of [[600100, 'downDefencecommandall'], [601100, 'downDefence']] as const) {
      const r = run([member('a', id)], [turn([S(1)], [C('quick')]), turn([], [C('quick')])])
      expect(r[1].enemyBuffs[0].some((b) => b.type === type)).toBe(true)
    }
  })

  it('沖田総司：通常攻撃の前に攻撃力アップ、宝具でクリティカル威力耐性ダウン', () => {
    const m = member('a', 102700)
    const plain = run([m], [turn([], [C('buster')])])
    const r = run([m], [turn([S(0)], [C('buster')])])
    expect(dmg(r[0])).toBeGreaterThan(dmg(plain[0]) * 1.15)
    const crit = (first: QcCard[]) => run([m], [turn([], first), turn([], [{ actor: 'a', card: 'buster', crit: true }])])[1]
    expect(dmg(crit([C('np')]))).toBeGreaterThan(dmg(crit([])))
  })

  it('タマモキャット：宝具の後は行動不能。弱体無効があれば防ぐ', () => {
    const m = member('a', 701600)
    const stunned = run([m], [turn([], [C('np')]), turn([S(0)], [C('buster')])])
    expect(stunned[1].stunned).toContain('a')
    expect(stunned[1].skillErrors[0]).not.toBeNull()
    const free = run([m], [turn([S(2)], [C('np')]), turn([], [C('buster')])])
    expect(free[1].stunned).toEqual([])
  })

  it('アルトリア：S2 で通常カードがすべて Buster になる', () => {
    const r = run([member('a', 100100)], [turn([S(1)], [C('arts')])])
    expect(r[0].cardAs.a).toBe('buster')
    expect(r[0].attacks[0].card).toBe('buster')
  })

  it('エリザベート〔ハロウィン〕：宝具の後の S1 で、敵の数だけ NP が増える', () => {
    const m = member('a', 502600)
    const r = run([m], [turn([], [C('np')]), turn([S(0)], [C('buster')])], quest(3))
    const base = run([m], [turn([], [C('np')]), turn([], [C('buster')])], quest(3))
    expect(r[1].gauges.a - base[1].gauges.a).toBeGreaterThanOrEqual(6000)
  })

  it('マシュ：聖剣装填の宝具を撃つと、次は攻撃宝具になる', () => {
    const svt = load<NiceServant>('servants/800100.json')
    const loader = svt.noblePhantasms.find((n) => n.functions.some((f) => f.buffs[0]?.type === 'tdTypeChangeBuster'))!
    const spec = buildUnit('a', svt, { level: 80, npLevel: 1, npId: loader.id, skillLevels: [10, 10, 10], appendLevels: [], fouAtk: 0 }, false, [])
    const r = run([{ uid: 'a', spec, ce: null }], [turn([], [C('np')]), turn([], [C('np')])])
    expect(r[0].attacks[0].targets).toHaveLength(0)
    expect(r[1].specs.a.np.damaging).toBe(true)
    expect(dmg(r[1])).toBeGreaterThan(0)
  })

  it('スター発生率アップと毎ターンのスター獲得が効く', () => {
    const stars = (slot?: number) => run([member('a', 600100)], [turn(slot === undefined ? [] : [S(slot)], [C('quick'), C('quick'), C('quick')]), turn([], [])])[1].stars
    expect(stars(2)).toBeGreaterThan(stars())
    const regen = run([member('a', 201800)], [turn([S(1)], []), turn([], [])])
    expect(regen[1].stars).toBeGreaterThanOrEqual(10)
  })

  it('防御無視の状態は、敵の防御力アップを無視する', () => {
    const up: EnemySpec['passives'] = [{ kind: 'buff', target: 'self', buffType: 'upDefence', value: 500, turn: -1, count: -1, rate: 1000, cond: { self: [], selfAnd: false, op: [], opAnd: false, holder: [], holderNegative: false }, targetTraits: [] }]
    const m = member('a', 800100, 80)
    const svt = load<NiceServant>('servants/800100.json')
    const sword = svt.noblePhantasms.find((n) => n.card === '2')!
    const spec = buildUnit('a', svt, { level: 80, npLevel: 1, npId: sword.id, skillLevels: [10, 10, 10], appendLevels: [], fouAtk: 0 }, false, [])
    const a = run([{ ...m, spec }], [turn([], [C('np')])], quest(1, { passives: up }))
    const b = run([{ ...m, spec }], [turn([], [C('np')])])
    expect(dmg(a[0])).toBe(dmg(b[0]))
  })
})

describe.skipIf(!live)('実データの効果（No.101 以降）', () => {
  const rel = live ? load<Relations>('relations.json') : (undefined as unknown as Relations)
  const byNo = (no: number) => load<{ id: number; collectionNo: number }[]>('basic_servant.json').find((s) => s.collectionNo === no)!.id
  const run = (m: QcMember[], turns: QcTurn[], q = quest()) => runQuestCalc(m, null, q, rel, opts, turns, true)
  const of = (no: number, uid = 'a', appends = [0, 0, 0, 0, 0]): QcMember => {
    const spec = buildUnit(uid, load<NiceServant>(`servants/${byNo(no)}.json`), { level: 90, npLevel: 1, skillLevels: [10, 10, 10], appendLevels: appends, fouAtk: 1000 }, false, [])
    return { uid, spec, ce: null }
  }
  const has = (b: { type: string }[], type: string) => b.some((x) => x.type === type)

  it('光のコヤンスカヤ：付けた相手の Buster 通常攻撃で NP が 1 回増える', () => {
    const go = (skill: boolean) => run([of(314, 'a'), of(2, 'b')], [turn(skill ? [S(1, 'a', 'b')] : [], [C('buster', 'b')])], quest(3))[0].gaugesAfter.b
    expect(go(true) - go(false)).toBe(1000)
  })

  it('攻撃時追加効果（本体のみ）：小野小町・花咲翁', () => {
    const r = run([of(435)], [turn([S(0)], [C('arts')])], quest(3))
    const base = run([of(435)], [turn([], [C('arts')])], quest(3))
    expect(r[0].gaugesAfter.a).toBeGreaterThan(base[0].gaugesAfter.a)
  })

  it('宮本武蔵：ヒット数 2 倍で NP が増える', () => {
    const gain = (skill: boolean) => run([of(153)], [turn(skill ? [S(0)] : [], [C('quick')])])[0].gaugesAfter.a
    expect(gain(true)).toBeGreaterThan(gain(false) * 1.8)
  })

  it('Ｕ－オルガマリー：Extra Attack が全体攻撃', () => {
    const r = run([of(444)], [turn([], [C('arts'), C('arts'), C('buster')])], quest(3))
    expect(r[0].attacks.at(-1)!.card).toBe('extra')
    expect(r[0].attacks.at(-1)!.targets).toHaveLength(3)
  })

  it('ターン終了時・数ターン後に付くバフ', () => {
    expect(has(run([of(350)], [turn([S(2)], []), turn([], [])])[1].buffs.a, 'upNpdamage')).toBe(true)
    expect(has(run([of(395)], [turn([S(1)], []), turn([], [])])[1].buffs.a, 'upCriticaldamage')).toBe(true)
    const bunny = run([of(265)], [turn([S(0)], []), turn([], [])])
    expect(has(bunny[0].buffs.a, 'upAtk')).toBe(false)
    expect(has(bunny[1].buffs.a, 'upAtk')).toBe(true)
  })

  it('アルテラ・ザ・サン〔タ〕・巴御前：S の 3 ターン後に行動不能', () => {
    for (const [no, slot] of [[197, 2], [290, 0]]) {
      const r = run([of(no)], [turn([S(slot)], []), turn([], []), turn([], []), turn([], [])])
      expect([r[2].stunned.length, r[3].stunned.length]).toEqual([0, 1])
    }
  })

  it('サクラシリーズ・味方吸収の NP', () => {
    // Λ：自分以外から NP を吸う
    const r = run([of(266, 'a'), of(2, 'b')], [turn([], [C('arts', 'b')]), turn([S(2)], [])])
    expect(r[1].gauges.b).toBe(Math.max(0, r[0].gaugesAfter.b - 3000))
    expect(r[1].gauges.a).toBeGreaterThan(0)
  })

  it('カズラドロップ S1：次のターンにも敵の防御デバフが付く', () => {
    const r = run([of(426)], [turn([S(0)], []), turn([], [])])
    expect(has(r[1].enemyBuffs[0], 'downDefencecommandall')).toBe(true)
  })
})
