// 実データで、変身・攻撃時の発動・スターなどがクエスト計算に反映されることを確かめる。LIVE=1 で実行（npm run data が先に必要）。
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { cardModOf } from '../../calc/cardMod'
import type { CommandCodeSummary } from '../../data/slim'
import type { NiceServant } from '../../data/atlasTypes'
import { runQuestCalc, type QcCard, type QcMember, type QcSkill, type QcTurn } from '../../calc/questCalc'
import { buildUnit, type ClassBoardInput } from '../../engine/parse/unit'
import { MAGIC_BULLET, type EnemySpec, type QuestSpec, type Relations, type SimOptions } from '../../engine/types'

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

describe.skipIf(!live)('実データの効果：選択式・宝具の切り替え・再装填・ランクアップ', () => {
  const rel = live ? load<Relations>('relations.json') : (undefined as unknown as Relations)
  const ids = live ? Object.fromEntries(load<{ id: number; collectionNo: number }[]>('basic_servant.json').map((x) => [x.collectionNo, x.id])) : {}
  const get = (no: number, uid = 'a', appends = [0, 0, 0, 0, 0], npId?: number): QcMember => {
    const svt = load<NiceServant>(`servants/${ids[no]}.json`)
    return { uid, spec: buildUnit(uid, svt, { level: 90, npLevel: 1, skillLevels: [10, 10, 10], appendLevels: appends, fouAtk: 1000, npId }, false, []), ce: null }
  }
  const run = (m: QcMember[], turns: QcTurn[], q = quest(), o = opts) => runQuestCalc(m, null, q, rel, o, turns, true)
  const P = (slot: number, pick: number, actor = 'a', target?: string): QcSkill => ({ ...S(slot, actor, target), pick })
  const labels = (m: QcMember, slot: number) => m.spec.skills[slot].choices?.map((c) => c.label)
  const sum = (b: { type: string; value: number }[], type: string) => b.filter((x) => x.type === type).reduce((s, x) => s + x.value, 0)

  it('スキル再装填：各スキル 1 回だけ CT が 1 短くなり、合計はレベルの回数まで', () => {
    const none = run([get(2)], [turn([S(0)], [])])[0]
    const base = run([get(2)], [turn([S(0)], []), turn([], [])])[1].cooldowns.a[0]
    const m = get(2, 'a', [0, 0, 0, 0, 1])
    const r = run([m], [turn([S(0), S(1)], []), turn([], [])])
    expect(none.skillErrors).toEqual([null])
    expect(r[1].cooldowns.a[0]).toBe(base - 1)
    // Lv1 は合計 1 回。2 つ目のスキルは縮まない
    const plain = run([get(2)], [turn([S(1)], []), turn([], [])])[1].cooldowns.a[1]
    expect(r[1].cooldowns.a[1]).toBe(plain)
    // Lv10 は 3 回。2 つ目も縮む
    const max = run([get(2, 'a', [0, 0, 0, 0, 10])], [turn([S(0), S(1)], []), turn([], [])])[1]
    expect(max.cooldowns.a.slice(0, 2)).toEqual([base - 1, plain - 1])
  })

  it('自身・全体のスキルチャージ短縮は、使ったスキル自身にも掛かる', () => {
    // 2 ターン目の残り CT。Lv10 の CT は coolDown の値で、1 ターン経過と短縮の分だけ減る
    const cd = (id: number, slot: number, target?: string) => {
      const m = get(id)
      const r = run([m], [turn([S(slot, 'a', target)], []), turn([], [])])[1]
      return m.spec.skills[slot].cooldown - 1 - r.cooldowns.a[slot]
    }
    expect(cd(444, 0)).toBe(2) // U-オルガマリー S1（自身）
    expect(cd(104, 2, 'a')).toBe(1) // ジェロニモ S3（味方単体を自分に）
    expect(cd(444, 1)).toBe(0)
  })

  it('選択式のスキルは、選んだ効果だけが付く', () => {
    const m = get(259) // シャルロット：Arts・クリ威力・宝具威力
    expect(labels(m, 2)).toEqual(['Artsアップ', 'クリティカル威力アップ', '宝具威力アップ'])
    const crit = run([m], [turn([P(2, 1)], [])])[0].buffs.a
    expect([sum(crit, 'upCriticaldamage') > 0, sum(crit, 'upNpdamage'), sum(crit, 'upCommandall')]).toEqual([true, 0, 0])
    // 指定が無ければ宝具に効くもの
    expect(sum(run([m], [turn([S(2)], [])])[0].buffs.a, 'upNpdamage')).toBeGreaterThan(0)
  })

  it('静希草十郎 S3：次のターンに、選んだ色にすべてのカードが変わる', () => {
    const r = run([get(414)], [turn([P(2, 1)], []), turn([], [])])
    expect(r[0].cardAs.a).toBeUndefined()
    expect(r[1].cardAs.a).toBe('arts')
  })

  it('宝具タイプの切り替え（スペース・イシュタル／エミヤ／ＢＢドバイ）', () => {
    const ish = get(268)
    expect(labels(ish, 1)).toEqual(['Arts', 'Buster', 'Quick'])
    expect(run([ish], [turn([P(1, 1)], [])])[0].specs.a.np.card).toBe('buster')
    expect(run([ish], [turn([S(1)], [])])[0].specs.a.np.card).toBe('arts')
    const emiya = get(11)
    const r = run([emiya], [turn([P(2, labels(emiya, 2)!.indexOf('Arts'))], []), turn([], [])])
    expect([r[0].specs.a.np.card, r[1].specs.a.np.card]).toEqual(['arts', 'buster'])
    const bb = get(421)
    expect(labels(bb, 2)).toEqual(['全体', '補助'])
    expect(run([bb], [turn([P(2, 1)], [C('np')])], quest(3))[0].attacks[0].targets).toHaveLength(0)
  })

  it('宝具の単体化（ＵＤＫ－バーゲスト）と、月下・日輪（玉兎）', () => {
    const b = get(391)
    expect(run([b], [turn([S(2)], [C('np')])], quest(3))[0].attacks[0].targets).toHaveLength(3)
    expect(run([b], [turn([P(2, 1)], [C('np')])], quest(3))[0].attacks[0].targets).toHaveLength(1)
    const u = get(448)
    expect(labels(u, 1)).toEqual(['月下（全体）', '日輪（単体）'])
    // 開始時は日輪（単体）
    expect(run([u], [turn([], [C('np')])], quest(3))[0].attacks[0].targets).toHaveLength(1)
    const moon = run([u], [turn([P(1, 0)], [C('np')])], quest(3))[0]
    expect(moon.attacks[0].targets).toHaveLength(3)
    // 月下ではカード性能 +6% が働く
    expect(sum(moon.buffs.a, 'upCommandall')).toBeGreaterThan(0)
  })

  it('フローラ S3：冥界の花園に変身し、5 ターン後に戻る', () => {
    const f = get(464)
    const r = run([f], [turn([P(2, 1)], []), turn([], []), turn([], []), turn([], []), turn([], []), turn([], [])])
    expect([r[0].specs.a.svtId, r[4].specs.a.svtId, r[5].specs.a.svtId]).toEqual([f.spec.transform!.svtId, f.spec.transform!.svtId, f.spec.svtId])
    // 宝具は味方全体の攻撃力も上げる
    const np = run([f, get(2, 'b')], [turn([], [C('np')]), turn([], [])])[1]
    expect(sum(np.buffs.b, 'upAtk')).toBeGreaterThan(0)
  })

  it('紅閻魔 S1：使うたびに次の配膳になる', () => {
    const r = run([get(475)], [turn([S(0)], []), turn([S(0)], []), turn([S(0)], [])])
    expect(r.map((x) => x.skillErrors[0])).toEqual([null, null, null])
    expect(sum(r[0].buffs.a, 'upAtk')).toBeGreaterThan(0)
    // 3 回目は NP
    expect(r[2].gauges.a).toBeGreaterThan(r[1].gaugesAfter.a)
  })

  it('カズラドロップ S3：敵と同じクラスになり、3 ターンで戻る', () => {
    const r = run([get(426)], [turn([S(2)], []), turn([], []), turn([], []), turn([], [])], quest(1, { className: 'saber' }))
    expect([r[0].specs.a.className, r[3].specs.a.className]).toEqual(['saber', get(426).spec.className])
  })

  it('インドラ：最大 HP アップを受けると NP が増える', () => {
    // 紅閻魔の S1 は 2 回目が最大 HP アップ
    const r = run([get(442, 'a'), get(475, 'b')], [turn([S(0, 'b')], []), turn([S(0, 'b')], [])])
    expect(r[1].gauges.a - r[0].gaugesAfter.a).toBe(1000)
  })

  it('ソロモン S2：ほかのキャスターの宝具で NP が増える', () => {
    const team = () => [get(459, 'a'), get(37, 'b')]
    const with2 = run(team(), [turn([], [C('arts', 'a')]), turn([S(1)], [C('np', 'b')])])[1]
    const without = run(team(), [turn([], [C('arts', 'a')]), turn([], [C('np', 'b')])])[1]
    expect(with2.gaugesAfter.a).toBeGreaterThanOrEqual(without.gaugesAfter.a)
  })

  it('アムール S1：ターン終了時に味方の NP を吸う', () => {
    const team = () => [get(305, 'a'), get(2, 'b')]
    const r = run(team(), [turn([S(0)], [C('arts', 'b')])])[0]
    const plain = run(team(), [turn([], [C('arts', 'b')])])[0]
    expect(r.gaugesAfter.b).toBeLessThan(plain.gaugesAfter.b)
  })

  it('葛飾北斎 S3：Arts の宝具の前に敵の防御が下がる', () => {
    const h = get(198)
    const r = run([h], [turn([S(2)], [C('np')])])[0]
    const no = run([{ ...h, spec: { ...h.spec, skills: h.spec.skills.map((s) => ({ ...s, effects: s.effects.filter((e) => !(e.kind === 'buff' && e.trigger?.np)) })) } }], [turn([S(2)], [C('np')])])[0]
    expect(r.attacks[0].targets[0].damage).toBeGreaterThan(no.attacks[0].targets[0].damage)
  })

  it('蒼崎青子 S3：対象のデメリットを無効にする', () => {
    const r = run([get(413, 'a'), get(16, 'b')], [turn([S(2, 'a', 'b'), S(2, 'b')], []), turn([], [])])
    expect(r[1].dead).toEqual([])
  })

  it('コマンドコードの攻撃時の効果：呪い・スター・NP（再使用 3 ターン）・宝具威力アップ', () => {
    const codes = load<CommandCodeSummary[]>('command_codes.json')
    const card = (name: string): QcCard => ({ actor: 'a', card: 'buster', mod: cardModOf({ code: codes.find((c) => c.name === name)!.id }, codes, 'a:buster0') })
    const m = member('a', 100100)
    const curse = run([m], [turn([], [card('森域の魔獣')])])
    const after = run([m], [turn([], [card('森域の魔獣')]), turn([], [])])
    expect(curse[0].attacks).toHaveLength(1)
    expect(after[1].enemyBuffs[0].some((b) => b.type === 'reduceHp')).toBe(true)
    const star = run([m], [turn([], [card('聖夜の極光')])])
    const plain = run([m], [turn([], [C('buster')])])
    expect(star[0].attacks[0].stars - plain[0].attacks[0].stars).toBe(4)
    const np = run([m], [1, 2, 3, 4].map(() => turn([], [card('花の魔術師')])))
    const base = run([m], [1, 2, 3, 4].map(() => turn([], [C('buster')])))
    const gain = np.map((r, i) => r.gaugesAfter.a - r.gauges.a - (base[i].gaugesAfter.a - base[i].gauges.a))
    expect(gain).toEqual([1000, 0, 0, 1000])
    const up = run([m], [turn([], [card('ダ・ヴィンチちゃん'), C('np')])])
    const no = run([m], [turn([], [C('buster'), C('np')])])
    expect(up[0].attacks[1].targets[0].damage).toBeGreaterThan(no[0].attacks[1].targets[0].damage)
  })

  it('コマンドコードの呪い・バフは、使ったターンの欄に出る。説明チップは今の再臨の分だけ', () => {
    const codes = load<CommandCodeSummary[]>('command_codes.json')
    const card = (name: string): QcCard => ({ actor: 'a', card: 'buster', mod: cardModOf({ code: codes.find((c) => c.name === name)!.id }, codes, 'a:buster0') })
    const m = member('a', 100100)
    const curse = run([m], [turn([], [card('森域の魔獣')])])
    expect(curse[0].enemyBuffs[0].some((b) => b.type === 'reduceHp')).toBe(true)
    const up = run([m], [turn([], [card('ダ・ヴィンチちゃん')])])
    expect(up[0].buffs.a.some((b) => b.type === 'upNpdamage')).toBe(true)
    const crit = run([m], [turn([], [card('天の女主人')])])
    expect(crit[0].buffs.a.some((b) => b.type === 'upCriticaldamage')).toBe(true)
    const olga = member('a', 4000100).spec.skills
    for (const s of olga) expect(s.tip).not.toMatch(/姿の時/)
    expect(olga[0].tip).toContain('攻撃力をアップ')
    expect(olga[0].tip).not.toContain('カードを配り直す')
  })

  it('全滅していたら、カードを出す騎が変わるときと宝具の前で止まる', () => {
    const q = quest(1, { hp: 1 })
    const r = run([member('a', 100100), member('b', 100200)], [turn([], [C('buster'), C('buster'), C('buster', 'b')])], q)
    expect(r[0].attacks.map((x) => !!x.skipped)).toEqual([false, false, true])
    const np = run([member('a', 100100)], [turn([], [C('buster'), C('np')])], q)
    expect(np[0].attacks.map((x) => !!x.skipped)).toEqual([false, true])
  })

  it('プトレマイオス・メリュジーヌ：段階の姿で始まり、スキル 3 で宝具と顔が変わる', () => {
    const p = member('a', 205000)
    expect(p.spec.np.name).toContain('月は知らず')
    const r = run([p], [turn([S(2)], [C('np')])], quest(3))
    expect(r[0].specs.a.np.name).toBe('王の書庫')
    expect(r[0].specs.a.face).toContain('f_2050002')
    expect(r[0].attacks[0].targets).toHaveLength(3)
    // 第三段階から始めると、スキル 3 で第一段階に戻る
    const svt = load<NiceServant>('servants/205000.json')
    const third = buildUnit('a', svt, { level: 90, npLevel: 1, skillLevels: [10, 10, 10], appendLevels: [0, 0, 0, 0, 0], fouAtk: 1000, skillIds: { 3: 2281675 } }, false, [])
    expect(third.np.name).toBe('王の書庫')
    const back = run([{ uid: 'a', spec: third, ce: null }], [turn([S(2)], [])])
    expect(back[0].specs.a.np.name).toContain('月は知らず')
    // 一度変わって、CT 後にもう一度使うと元の姿に戻る
    const twice = run([p], [turn([S(2)], []), ...Array.from({ length: 6 }, () => turn([], [])), turn([S(2)], [])])
    expect(twice[7].skillErrors).toEqual([null])
    expect(twice[7].specs.a.np.name).toContain('月は知らず')

    const m = member('a', 304800)
    expect(m.spec.np.name).toContain('今は知らず')
    const mr = run([m], [turn([S(2)], [])])
    expect(mr[0].specs.a.np.name).toContain('誰も知らぬ')
    expect(mr[0].specs.a.face).toContain('f_3048002')
    expect(mr[0].specs.a.skills[2].tip).not.toContain('姿の時')
  })

  it('蒼崎青子・U-オルガマリーの顔は、姿に合わせる', () => {
    const a = member('a', 2501400)
    const r = run([a], [turn([], [C('np')]), turn([], [])])
    expect(r[1].specs.a.face).toContain('f_25015002')
    expect(member('a', 4000100).spec.face).toContain('f_40001002')
  })
})
