// 手動計算機の入力（％）が formula.ts の千分率に正しく変換されるかの確認。期待値は formula.test.ts（アルトリア Lv90 vs 天のキャスター）と同じ。
import { describe, expect, it } from 'vitest'
import { calcManual } from './manualCalc'
import type { ManualInput } from './manualCalc'

const base: ManualInput = {
  atk: '11221', fou: '0', ceAtk: '0', rate: '400', flat: '', card: 'buster', classAdv: '1', attrAdv: '0.9',
  atkUp: '', defDown: '', cardUp: '', cardDown: '', npUp: '', npDown: '', boost: false, special: '', specialRes: '',
  spNp: '100', power: '', hits: [33, 67],
}
const dmg = (p: Partial<ManualInput>, random = 900) => calcManual({ ...base, ...p }, random).total

describe('手動計算機', () => {
  it('宝具倍率・相性', () => expect(dmg({})).toBe(12542))
  it('宝具 5', () => expect(dmg({ rate: '600' })).toBe(18814))
  it('色バフ・色デバフ', () => {
    expect(dmg({ cardUp: '50' })).toBe(18814)
    expect(dmg({ cardDown: '50' })).toBe(18814)
    expect(dmg({ cardUp: '30', cardDown: '20' })).toBe(18814)
  })
  it('攻バフ・防デバフ', () => {
    expect(dmg({ atkUp: '18' })).toBe(14800)
    expect(dmg({ atkUp: '8', defDown: '10' })).toBe(14800)
  })
  it('特殊耐性・威力アップ・宝バフ', () => {
    expect(dmg({ specialRes: '40' })).toBe(7525)
    expect(dmg({ power: '40' })).toBe(17559)
    expect(dmg({ power: '20', npUp: '20' })).toBe(17559)
    expect(dmg({ npUp: '30', npDown: '10' })).toBe(17559)
  })
  it('宝ブーストは宝バフが 2 倍（上限 500%）', () => {
    expect(dmg({ npUp: '20', boost: true })).toBe(dmg({ npUp: '40' }))
    expect(dmg({ npUp: '400', boost: true })).toBe(dmg({ npUp: '500' }))
  })
  it('乱数・hit 配分の合計', () => {
    expect(dmg({}, 1100)).toBe(15330)
    const r = calcManual(base, 900)
    expect(r.hits.reduce((a, b) => a + b, 0)).toBe(r.total)
  })
})
