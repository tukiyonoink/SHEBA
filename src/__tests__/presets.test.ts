import { describe, expect, it } from 'vitest'
import { activePreset, memberEntry, presetWarnings, removeMember, searchOwned, setSlot, slotEntries, slotsOf } from '../presets'
import { defaultState, newServantEntry } from '../store'
import type { AppState } from '../store'

const base = (): AppState => {
  const a = newServantEntry(1, false, 5, 5)
  const b = newServantEntry(2, false, 5, 4)
  return { ...defaultState(), owned: [a, b] }
}

describe('編成', () => {
  it('編成なしなら所持全部', () => {
    const s = base()
    expect(searchOwned(s, new Map())).toHaveLength(2)
  })
  it('編成の騎だけを使い、所持外・上書きは警告する', () => {
    const s: AppState = {
      ...base(),
      svtPresets: [{ id: 'p', name: 'x', members: [{ svtId: 1, override: { skills: [10, 10, 10], fou: 2000 } }, { svtId: 99 }] }],
      activeSvtPreset: 'p',
    }
    const list = searchOwned(s, new Map())
    expect(list.map((e) => e.svtId)).toEqual([1, 99])
    expect(list[0].fou).toBe(2000)
    expect(s.owned[0].fou).toBe(1000) // 大元は変わらない
    expect(memberEntry(s, { svtId: 99 }).owned).toBe(false)
    const w = presetWarnings(s, activePreset(s), new Map())
    expect(w).toHaveLength(2)
  })
})

describe('編成の枠', () => {
  const preset = { id: 'p', name: 'x', members: [{ svtId: 1 }, { svtId: 2 }] }
  it('同じ騎は 1 枠だけで、枠から枠へ動かすと入れ替わる', () => {
    let p = setSlot(setSlot(preset, 0, 1), 4, 2)
    expect(slotsOf(p)).toEqual([1, null, null, null, 2, null])
    p = setSlot(p, 4, 1)
    expect(slotsOf(p)).toEqual([2, null, null, null, 1, null])
    expect(slotsOf(setSlot(p, 0, null))).toEqual([null, null, null, null, 1, null])
  })
  it('外した騎は枠からも消え、クエスト計算には枠の番号つきで渡る', () => {
    const p = setSlot(setSlot(preset, 0, 1), 3, 2)
    expect(slotEntries(base(), p, new Map()).map((x) => [x.slot, x.entry.svtId])).toEqual([[0, 1], [3, 2]])
    const q = removeMember(p, 1)
    expect(q.members).toEqual([{ svtId: 2 }])
    expect(slotsOf(q)).toEqual([null, null, null, 2, null, null])
  })
})
