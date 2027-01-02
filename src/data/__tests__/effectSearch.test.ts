import { describe, expect, it } from 'vitest'
import type { EffectRow } from '../effectIndex'
import {
  clearedCondition,
  CT_OPTIONS,
  emptyPick,
  emptyServantFilter,
  isPicked,
  matchPick,
  newCondition,
  pickText,
  searchServants,
  setPickMode,
  TURN_OPTIONS,
  togglePick,
  type EffectCondition,
  type SearchServant,
} from '../effectSearch'

describe('持続・最小CT の選び方', () => {
  it('以上は押した値より大きい選択肢をまとめて選ぶ', () => {
    const p = togglePick(emptyPick('atLeast'), 3, TURN_OPTIONS)
    expect([...p.values].sort()).toEqual([3, 5, 6])
    expect(isPicked(p, 5)).toBe(true)
    expect(isPicked(p, 2)).toBe(false)
    // 選択肢に無い 4T も当てはまる
    expect(matchPick(p, 4)).toBe(true)
    expect(matchPick(p, 2)).toBe(false)
    expect(matchPick(p, undefined)).toBe(false)
  })
  it('以上は、選んでいる下限を押すと全部外し、ほかを押すと下限を移す', () => {
    const p = togglePick(emptyPick('atLeast'), 3, TURN_OPTIONS)
    expect(togglePick(p, 3, TURN_OPTIONS).values).toEqual([])
    expect(togglePick(p, 5, TURN_OPTIONS).values).toEqual([6, 5])
    expect(togglePick(p, 1, TURN_OPTIONS).values).toEqual([6, 5, 3, 2, 1])
  })
  it('選択は 1 つずつ切り替え、以上に戻すと下限からまとめる', () => {
    let p = togglePick(togglePick(emptyPick('pick'), 1, TURN_OPTIONS), 5, TURN_OPTIONS)
    expect(p.values).toEqual([1, 5])
    expect(matchPick(p, 3)).toBe(false)
    p = setPickMode(p, 'atLeast', TURN_OPTIONS)
    expect(p.values).toEqual([6, 5, 3, 2, 1])
    expect(setPickMode(p, 'pick', TURN_OPTIONS).values).toEqual(p.values)
  })
  it('以下は押した値より小さい選択肢をまとめて選び、以上と切り替えると境目を引き継ぐ', () => {
    const p = togglePick(emptyPick('atMost'), 6, CT_OPTIONS)
    expect(p.values).toEqual([6, 5, 4, 3, 1])
    expect(matchPick(p, 2)).toBe(true)
    expect(matchPick(p, 7)).toBe(false)
    expect(pickText(p, '')).toBe('6以下')
    expect(togglePick(p, 6, CT_OPTIONS).values).toEqual([])
    expect(setPickMode(p, 'atLeast', CT_OPTIONS).values).toEqual([10, 8, 7, 6])
  })
})

const row = (s: number, k: 0 | 1, ct: number | undefined, e: EffectRow['e']): EffectRow => ({ s, k, n: `${s}-${k}`, d: e.map((x) => x[0]).join('\n'), b: e.map((x) => [x[0]]), ct, e })
const servant = (id: number, rarity = 5): SearchServant => ({ id, rarity, collectionNo: id, classKey: 'saber' })
const index = [
  row(1, 0, 5, [['攻撃力アップ', 'party', 3, '20%']]),
  row(1, 0, 7, [['NPチャージ', 'self', 0, '50%']]),
  row(2, 0, 8, [['攻撃力アップ', 'party', 1, '30%']]),
  row(2, 0, 6, [['NPチャージ', 'party', 0, '20%']]),
  row(3, 0, 5, [['攻撃力アップ', 'self', 3, '50%']]),
]
const basics = [servant(1), servant(2), servant(3)]
const cond = (id: number, p: Partial<EffectCondition>): EffectCondition => ({ ...newCondition(id), ...p })
const ids = (conditions: EffectCondition[], condition = 0) =>
  searchServants(index, basics, conditions, emptyServantFilter, new Set(), { by: 'amount', condition }).map((r) => r.b.id)

describe('複数の条件', () => {
  const atk = cond(1, { catLabel: '攻撃力' })
  const np = cond(2, { catLabel: 'NP' })
  it('すべての条件を満たすサーヴァントだけを出す', () => {
    expect(ids([atk])).toEqual([3, 2, 1])
    expect(ids([atk, np])).toEqual([2, 1])
  })
  it('条件ごとに別の絞り込みを掛ける', () => {
    const long = cond(1, { catLabel: '攻撃力', targets: ['party'], turns: { mode: 'atLeast', values: [3, 5, 6] } })
    const self = cond(2, { catLabel: 'NP', targets: ['self'] })
    expect(ids([long])).toEqual([1])
    expect(ids([long, self])).toEqual([1])
    expect(ids([long, { ...self, targets: ['party'] }])).toEqual([])
  })
  it('累計の絞り込み用の効果の数値は、数値の切り替えに関係なく効く', () => {
    const sum = (min: string) => cond(1, { catLabel: '累計', sumKeys: ['NPチャージ'], amounts: { NPチャージ: [min, ''] } })
    expect(ids([sum('')])).toEqual([2, 1])
    expect(ids([sum('30')])).toEqual([1])
  })
  it('並べ替えに使う条件を選べる', () => {
    expect(ids([atk, np], 0)).toEqual([2, 1])
    expect(ids([atk, np], 1)).toEqual([1, 2])
  })
  it('未選択の条件は無視し、条件が 1 つも無ければ何も出さない', () => {
    expect(ids([atk, newCondition(2)])).toEqual([3, 2, 1])
    expect(ids([newCondition(1)])).toEqual([])
    expect(ids([cond(1, { catLabel: '累計' })])).toEqual([])
  })
  it('当てはまった行をまとめ、探している行を太字にする', () => {
    const [first] = searchServants(index, basics, [atk, np], emptyServantFilter, new Set(), { by: 'amount', condition: 0 })
    expect(first.rows.map((r) => r.bold)).toEqual([[true], [true]])
  })
  it('絞り込みの解除は系統と選び方を残す', () => {
    const c = cond(1, { catLabel: '攻撃力', targets: ['party'], turns: { mode: 'pick', values: [3] } })
    expect(clearedCondition(c)).toMatchObject({ catLabel: '攻撃力', targets: [], turns: { mode: 'pick', values: [] } })
  })
})

describe('特攻の特性', () => {
  const rows = [row(1, 0, 6, [['特攻付与:竜', 'self', 3, '50%']]), row(2, 0, 6, [['特攻付与:魔性', 'self', 3, '80%']])]
  const basics = [1, 2].map((id): SearchServant => ({ id, rarity: 5, collectionNo: id, classKey: 'saber' }))
  const hits = (specials: string[]) => searchServants(rows, basics, [{ ...newCondition(1, '累計'), sumKeys: ['特攻'], specials }], emptyServantFilter, new Set(), { by: 'amount', condition: 0 }).map((h) => h.b.id)
  it('選んだ特性の特攻だけを数える。選ばなければすべて', () => {
    expect(hits([])).toEqual([2, 1])
    expect(hits(['特攻付与:竜'])).toEqual([1])
  })
})

describe('対象で絞るときのスター', () => {
  const rows = [
    row(1, 0, 6, [['スター獲得', 'self', 0, '50個'], ['クリ威力アップ', 'party', 3, '30%']]),
    row(2, 0, 6, [['NPチャージ', 'self', 0, '50%'], ['クリ威力アップ', 'party', 3, '30%']]),
  ]
  const basics = [1, 2].map((id): SearchServant => ({ id, rarity: 5, collectionNo: id, classKey: 'saber' }))
  const ids = (patch: Partial<EffectCondition>) => searchServants(rows, basics, [{ ...newCondition(1, '累計'), ...patch }], emptyServantFilter, new Set(), { by: 'rarity', condition: 0 }).map((h) => h.b.id)
  it('スター獲得は「自身」でもパーティの星なので、味方を対象にした絞り込みに当てはまる。ほかの自身の効果は当てはまらない', () => {
    expect(ids({ sumKeys: ['クリ威力アップ', 'スター獲得'], amounts: { スター獲得: ['1', ''] }, targets: ['party', 'others', 'one'] })).toEqual([1])
    expect(ids({ sumKeys: ['NPチャージ'], targets: ['party'] })).toEqual([])
    expect(ids({ sumKeys: ['スター獲得'], targets: ['enemy'] })).toEqual([])
  })
})
