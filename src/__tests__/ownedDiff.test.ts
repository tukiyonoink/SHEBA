import { describe, expect, it } from 'vitest'
import { diffFromOwned, resetToOwned, updateOwned } from '../ownedDiff'
import { defaultState, newServantEntry } from '../store'

describe('所持の登録との違い', () => {
  const own = newServantEntry(1, false, 1, 5)
  const used = { ...own, uid: 'q', npLevel: 5, npSeconds: 8 }

  it('同じ値・所持外なら違いなし', () => {
    expect(diffFromOwned([own], { ...own, uid: 'q', grand: false, bond: 0 })).toBeNull()
    expect(diffFromOwned([], used)).toBeNull()
  })
  it('違う項目を挙げ、所持の値に戻せる', () => {
    const d = diffFromOwned([own], used)!
    expect(d.diffs.map((x) => x.text)).toEqual(['宝具Lv 1 → 5', '宝具秒数 自動 → 8'])
    const back = resetToOwned(used, d)
    expect(back.uid).toBe('q')
    expect(diffFromOwned([own], back)).toBeNull()
  })
  it('所持の登録を更新できる（グランドはクラス枠ごとに 1 騎）', () => {
    const other = { ...newServantEntry(2, false, 1, 5), grand: true }
    const extra = { ...newServantEntry(3, false, 1, 5), grand: true }
    const s = { ...defaultState(), owned: [own, other, extra] }
    // 1 と 2 は同じエクストラⅠの枠、3 は別の枠
    const basics = new Map([[1, { className: 'ruler' }], [2, { className: 'avenger' }], [3, { className: 'foreigner' }]])
    const entry = { ...used, grand: true }
    const next = updateOwned(s, entry, diffFromOwned(s.owned, entry)!, basics)
    expect(next.owned[0].npLevel).toBe(5)
    expect(next.owned[0].uid).toBe(own.uid)
    expect(next.owned[1].grand).toBe(false)
    expect(next.owned[2].grand).toBe(true)
    expect(diffFromOwned(next.owned, entry)).toBeNull()
  })
})
