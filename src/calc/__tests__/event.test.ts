import { describe, expect, it } from 'vitest'
import type { NiceServant } from '../../data/atlasTypes'
import { eventSkills } from '../../engine/parse/unit'

const skill = (name: string, num: number, priority: number, rank?: number) => ({
  name,
  functions: [{ funcquestTvals: [{ id: 94000001 }] }],
  extraPassive: [{ num, priority, ...(rank ? { condFriendshipRank: rank } : {}) }],
})

describe('イベント特攻の段階', () => {
  const svt = { extraPassive: [skill('低', 16, 1), skill('高', 16, 2), skill('別枠', 15, 1), skill('絆5', 10, 1, 5), skill('絆6', 10, 2, 6)] } as unknown as NiceServant
  it('同じ枠はいちばん上の 1 つ、別の枠は重なる', () => {
    expect(eventSkills(svt, 0).map((s) => s.name)).toEqual(['高', '別枠'])
  })
  it('絆が条件の段階は、絆レベルが届くものまで', () => {
    expect(eventSkills(svt, 5).map((s) => s.name)).toEqual(['高', '別枠', '絆5'])
    expect(eventSkills(svt, 10).map((s) => s.name)).toEqual(['高', '別枠', '絆6'])
  })
})
