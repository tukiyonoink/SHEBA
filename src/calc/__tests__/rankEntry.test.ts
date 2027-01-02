import { describe, expect, it } from 'vitest'
import { newServantEntry } from '../../state/store'
import { newRankTab, rankEntry } from '../../ui/ranking/saved'

describe('ランキングする騎の育成', () => {
  const svt = { id: 100100, rarity: 4 }
  const mine = { ...newServantEntry(svt.id, false, 5, 4), level: 100 }

  it('指定した育成を使う', () => {
    const tab = { ...newRankTab(), ownedBuild: false, build: { level: 120, skill: 6, append: 10, fou: 2000 } }
    expect(rankEntry(tab, svt, mine)).toMatchObject({ level: 120, npLevel: 1, skills: [6, 6, 6], appends: [10, 10, 10, 10, 10], fou: 2000 })
  })

  it('聖杯なしはレアリティごとの最大', () => {
    expect(rankEntry(newRankTab(), svt).level).toBe(80)
  })

  it('所持は、指定により登録の育成', () => {
    expect(rankEntry(newRankTab(), svt, mine)).toBe(mine)
  })
})
