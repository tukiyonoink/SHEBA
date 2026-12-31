import { describe, expect, it } from 'vitest'
import type { EquipSummary } from '../../data/atlas'
import { ceLevelNeedsMlb, ceLimitFromCap, ceLevelCaps } from '../parse/ce'

const ce = (rarity: number, lvMax: number) => ({ id: 1, collectionNo: 1, name: '', rarity, atkBase: 0, atkMax: 0, lvMax, skills: [] }) as unknown as EquipSummary

describe('礼装の凸数とレベル上限', () => {
  it('レアリティごとの上限', () => {
    expect(ceLevelCaps(ce(5, 100))).toEqual([20, 40, 60, 80, 100])
    expect(ceLevelCaps(ce(4, 80))).toEqual([20, 35, 50, 65, 80])
    expect(ceLevelCaps(ce(3, 60))).toEqual([20, 30, 40, 50, 60])
    expect(ceLevelCaps(ce(1, 50))).toEqual([10, 20, 30, 40, 50])
    expect(ceLevelCaps(ce(4, 1))).toBeUndefined()
  })
  it('上限から凸数', () => {
    expect(ceLimitFromCap(ce(4, 80), 20)).toBe(0)
    expect(ceLimitFromCap(ce(4, 80), 65)).toBe(3)
    expect(ceLimitFromCap(ce(4, 80), 80)).toBe(4)
    expect(ceLimitFromCap(ce(4, 80), 60)).toBeUndefined()
  })
  it('3 凸の上限を超えれば限凸', () => {
    expect(ceLevelNeedsMlb(ce(5, 100), 80)).toBe(false)
    expect(ceLevelNeedsMlb(ce(5, 100), 81)).toBe(true)
    expect(ceLevelNeedsMlb(ce(3, 60), 51)).toBe(true)
  })
})
