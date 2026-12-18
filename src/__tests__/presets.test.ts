import { describe, expect, it } from 'vitest'
import { activePreset, memberEntry, presetWarnings, searchOwned } from '../presets'
import { defaultState, newServantEntry } from '../store'
import type { AppState } from '../store'

const base = (): AppState => {
  const a = newServantEntry(1, false, 5, 5)
  const b = newServantEntry(2, false, 5, 4)
  return { ...defaultState(), owned: [a, b] }
}

describe('サーヴァントのプリセット', () => {
  it('プリセットなしなら所持全部', () => {
    const s = base()
    expect(searchOwned(s, new Map())).toHaveLength(2)
  })
  it('プリセットの騎だけを使い、所持外・上書きは警告する', () => {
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
