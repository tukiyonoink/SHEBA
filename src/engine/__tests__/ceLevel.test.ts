// 礼装レベルと ATK の確認。
import { describe, expect, it } from 'vitest'
import type { EquipSummary } from '../../data/slim'
import { buildCe, ceAtk, defaultCeLevel } from '../parse/ce'

// ★5 礼装（500 → 2000）の表の一部を模したもの
const growth = Array.from({ length: 100 }, (_, i) => Math.round(500 + (1500 * i) / 99))
const ce: EquipSummary = {
  id: 1,
  collectionNo: 1,
  name: 'テスト礼装',
  rarity: 5,
  atkBase: 500,
  atkMax: 2000,
  lvMax: 100,
  atkGrowth: growth,
  cost: 12,
  skills: [],
}

describe('礼装レベル', () => {
  it('既定は限凸なら最大レベル、未凸なら Lv1', () => {
    expect(defaultCeLevel(ce, true)).toBe(100)
    expect(defaultCeLevel(ce, false)).toBe(1)
    expect(ceAtk(ce, true)).toBe(2000)
    expect(ceAtk(ce, false)).toBe(500)
  })

  it('レベルを指定するとその ATK になる', () => {
    expect(ceAtk(ce, false, 20)).toBe(growth[19])
    expect(buildCe(ce, false, 20).atk).toBe(growth[19])
    // 範囲外は丸める
    expect(ceAtk(ce, true, 150)).toBe(2000)
    expect(ceAtk(ce, true, 0)).toBe(500)
  })

  it('レベルが違えば別の礼装として扱う', () => {
    expect(buildCe(ce, false, 20).key).not.toBe(buildCe(ce, false, 1).key)
  })

  it('表が無い古いデータでは従来どおり', () => {
    const old = { ...ce, atkGrowth: undefined, lvMax: undefined }
    expect(ceAtk(old, true, 20)).toBe(2000)
    expect(ceAtk(old, false, 20)).toBe(500)
  })
})
